import crypto from 'node:crypto';
import type { SessionInfoDTO } from '@srt/shared';
import { tooManyRequests, unauthorized } from '../utils/errors.js';
import type { LogService } from './log.service.js';

interface SessionRecord {
  id: string;
  csrfToken: string;
  createdAt: number;
  expiresAt: number;
  ip: string;
}

interface AttemptTracker {
  count: number;
  firstAttemptAt: number;
  blockedUntil: number;
}

export class AuthService {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly attempts = new Map<string, AttemptTracker>();
  private readonly passphraseHash: Buffer;
  private readonly sessionSecret: Buffer;
  private readonly ttlMs: number;
  private readonly maxFailedAttempts = 5;
  private readonly windowMs = 15 * 60 * 1000;
  private readonly lockoutMs = 15 * 60 * 1000;

  constructor(
    masterPassphrase: string,
    sessionSecret: string,
    sessionTtlHours: number,
    private readonly log: LogService
  ) {
    // Fixed-length SHA-256 digests so timingSafeEqual never leaks passphrase length
    this.passphraseHash = crypto.createHash('sha256').update(masterPassphrase).digest();
    this.sessionSecret = Buffer.from(sessionSecret, 'utf8');
    this.ttlMs = Math.max(sessionTtlHours, 0.25) * 60 * 60 * 1000;
    this.log.registerSecret(masterPassphrase);
    this.log.registerSecret(sessionSecret);
  }

  private signSessionId(sessionId: string): string {
    const mac = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(sessionId)
      .digest('base64url');
    return `${sessionId}.${mac}`;
  }

  private verifySignedToken(token: string | undefined | null): string | null {
    if (!token || !token.includes('.')) return null;
    const dotIndex = token.indexOf('.');
    const sessionId = token.slice(0, dotIndex);
    const providedMac = token.slice(dotIndex + 1);
    if (!sessionId || !providedMac) return null;

    const expectedMac = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(sessionId)
      .digest('base64url');

    const a = Buffer.from(providedMac);
    const b = Buffer.from(expectedMac);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    return sessionId;
  }

  private checkRateLimit(ip: string): void {
    const now = Date.now();
    const record = this.attempts.get(ip);
    if (!record) return;

    if (record.blockedUntil > now) {
      const remainingSec = Math.ceil((record.blockedUntil - now) / 1000);
      throw tooManyRequests(
        `Too many failed login attempts. Try again in ${remainingSec}s.`
      );
    }

    if (now - record.firstAttemptAt > this.windowMs) {
      this.attempts.delete(ip);
    }
  }

  private recordFailure(ip: string): void {
    const now = Date.now();
    const existing = this.attempts.get(ip);
    if (!existing || now - existing.firstAttemptAt > this.windowMs) {
      this.attempts.set(ip, { count: 1, firstAttemptAt: now, blockedUntil: 0 });
      return;
    }
    existing.count += 1;
    if (existing.count >= this.maxFailedAttempts) {
      existing.blockedUntil = now + this.lockoutMs;
      this.log.warn('auth', 'Dashboard login temporarily locked due to failed attempts', { ip });
    }
  }

  login(passphrase: string, ip: string): {
    cookieValue: string;
    csrfToken: string;
    expiresAt: Date;
  } {
    this.checkRateLimit(ip);

    const candidateHash = crypto.createHash('sha256').update(passphrase).digest();
    const valid = crypto.timingSafeEqual(candidateHash, this.passphraseHash);

    if (!valid) {
      this.recordFailure(ip);
      this.log.warn('auth', 'Failed dashboard login attempt', { ip });
      throw unauthorized('Invalid dashboard passphrase.');
    }

    this.attempts.delete(ip);
    this.pruneExpired();

    const sessionId = crypto.randomBytes(32).toString('base64url');
    const csrfToken = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    const expiresAtMs = now + this.ttlMs;

    this.sessions.set(sessionId, {
      id: sessionId,
      csrfToken,
      createdAt: now,
      expiresAt: expiresAtMs,
      ip
    });

    this.log.info('auth', 'Operator logged into dashboard', { ip });

    return {
      cookieValue: this.signSessionId(sessionId),
      csrfToken,
      expiresAt: new Date(expiresAtMs)
    };
  }

  logout(cookieValue: string | undefined): void {
    const sessionId = this.verifySignedToken(cookieValue);
    if (sessionId && this.sessions.delete(sessionId)) {
      this.log.info('auth', 'Operator logged out');
    }
  }

  getSession(cookieValue: string | undefined): SessionRecord | null {
    const sessionId = this.verifySignedToken(cookieValue);
    if (!sessionId) return null;

    const record = this.sessions.get(sessionId);
    if (!record) return null;

    if (Date.now() > record.expiresAt) {
      this.sessions.delete(sessionId);
      return null;
    }

    return record;
  }

  getSessionInfo(cookieValue: string | undefined): SessionInfoDTO {
    const session = this.getSession(cookieValue);
    if (!session) {
      return { authenticated: false, expiresAt: null, csrfToken: null };
    }
    return {
      authenticated: true,
      expiresAt: new Date(session.expiresAt).toISOString(),
      csrfToken: session.csrfToken
    };
  }

  verifyCsrf(session: SessionRecord, headerToken: string | undefined): boolean {
    if (!headerToken) return false;
    const a = Buffer.from(headerToken);
    const b = Buffer.from(session.csrfToken);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  pruneExpired(): void {
    const now = Date.now();
    for (const [id, record] of this.sessions.entries()) {
      if (now > record.expiresAt) this.sessions.delete(id);
    }
  }
}
