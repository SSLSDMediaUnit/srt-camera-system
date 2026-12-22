import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { parseEncryptionKey } from '@srt/config';
import { cameraCredentials, type DrizzleDB } from '@srt/database';
import { notFound } from '../utils/errors.js';
import type { LogService } from './log.service.js';

export interface DecryptedCredential {
  id: string;
  cameraId: string;
  passphrase: string;
  pbkeylen: 16 | 24 | 32;
  rotatedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export class CredentialService {
  private readonly encryptionKey: Buffer;
  private readonly algorithm = 'aes-256-gcm';

  constructor(
    private readonly db: DrizzleDB,
    rawEncryptionKey: string,
    private readonly log: LogService
  ) {
    this.encryptionKey = parseEncryptionKey(rawEncryptionKey);
    this.log.registerSecret(rawEncryptionKey);
  }

  generatePassphrase(): string {
    // 24 random bytes -> 32 URL-safe chars (clean for OBS/SRT URLs, strong entropy)
    const generated = crypto.randomBytes(24).toString('base64url');
    this.log.registerSecret(generated);
    return generated;
  }

  encrypt(plaintext: string): {
    encryptedPassphrase: string;
    iv: string;
    authTag: string;
  } {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(this.algorithm, this.encryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      encryptedPassphrase: encrypted.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64')
    };
  }

  decrypt(encryptedPassphrase: string, ivBase64: string, authTagBase64: string): string {
    const iv = Buffer.from(ivBase64, 'base64');
    const authTag = Buffer.from(authTagBase64, 'base64');
    const encrypted = Buffer.from(encryptedPassphrase, 'base64');

    const decipher = crypto.createDecipheriv(this.algorithm, this.encryptionKey, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
      'utf8'
    );
    this.log.registerSecret(decrypted);
    return decrypted;
  }

  createForCamera(cameraId: string, pbkeylen: 16 | 24 | 32 = 32): DecryptedCredential {
    const now = new Date().toISOString();
    const passphrase = this.generatePassphrase();
    const { encryptedPassphrase, iv, authTag } = this.encrypt(passphrase);
    const id = crypto.randomUUID();

    this.db
      .insert(cameraCredentials)
      .values({
        id,
        cameraId,
        encryptedPassphrase,
        iv,
        authTag,
        keyVersion: 1,
        pbkeylen,
        isActive: true,
        rotatedAt: null,
        revokedAt: null,
        createdAt: now
      })
      .run();

    this.log.info('credentials', 'Generated encrypted SRT credential for camera', { cameraId });

    return {
      id,
      cameraId,
      passphrase,
      pbkeylen,
      rotatedAt: null,
      revokedAt: null,
      createdAt: now
    };
  }

  getLatestMetadata(cameraId: string): {
    hasActiveCredential: boolean;
    credentialRotatedAt: string | null;
    credentialRevokedAt: string | null;
  } {
    const active = this.db
      .select({
        id: cameraCredentials.id,
        rotatedAt: cameraCredentials.rotatedAt,
        revokedAt: cameraCredentials.revokedAt
      })
      .from(cameraCredentials)
      .where(and(eq(cameraCredentials.cameraId, cameraId), eq(cameraCredentials.isActive, true)))
      .orderBy(desc(cameraCredentials.createdAt))
      .get();

    if (active) {
      return {
        hasActiveCredential: true,
        credentialRotatedAt: active.rotatedAt,
        credentialRevokedAt: active.revokedAt
      };
    }

    const latest = this.db
      .select({
        rotatedAt: cameraCredentials.rotatedAt,
        revokedAt: cameraCredentials.revokedAt
      })
      .from(cameraCredentials)
      .where(eq(cameraCredentials.cameraId, cameraId))
      .orderBy(desc(cameraCredentials.createdAt))
      .get();

    return {
      hasActiveCredential: false,
      credentialRotatedAt: latest?.rotatedAt ?? null,
      credentialRevokedAt: latest?.revokedAt ?? null
    };
  }

  getActiveCredential(cameraId: string): DecryptedCredential {
    const row = this.db
      .select()
      .from(cameraCredentials)
      .where(and(eq(cameraCredentials.cameraId, cameraId), eq(cameraCredentials.isActive, true)))
      .orderBy(desc(cameraCredentials.createdAt))
      .get();

    if (!row) {
      throw notFound('No active SRT credential exists for this camera. Rotate credentials to issue a new one.');
    }

    const passphrase = this.decrypt(row.encryptedPassphrase, row.iv, row.authTag);
    return {
      id: row.id,
      cameraId: row.cameraId,
      passphrase,
      pbkeylen: (row.pbkeylen === 16 || row.pbkeylen === 24 ? row.pbkeylen : 32) as 16 | 24 | 32,
      rotatedAt: row.rotatedAt,
      revokedAt: row.revokedAt,
      createdAt: row.createdAt
    };
  }

  rotate(cameraId: string, pbkeylen: 16 | 24 | 32 = 32): DecryptedCredential {
    const now = new Date().toISOString();
    this.db
      .update(cameraCredentials)
      .set({ isActive: false, revokedAt: now })
      .where(and(eq(cameraCredentials.cameraId, cameraId), eq(cameraCredentials.isActive, true)))
      .run();

    const passphrase = this.generatePassphrase();
    const { encryptedPassphrase, iv, authTag } = this.encrypt(passphrase);
    const id = crypto.randomUUID();

    this.db
      .insert(cameraCredentials)
      .values({
        id,
        cameraId,
        encryptedPassphrase,
        iv,
        authTag,
        keyVersion: 1,
        pbkeylen,
        isActive: true,
        rotatedAt: now,
        revokedAt: null,
        createdAt: now
      })
      .run();

    this.log.info('credentials', 'Rotated camera SRT credential', { cameraId });

    return {
      id,
      cameraId,
      passphrase,
      pbkeylen,
      rotatedAt: now,
      revokedAt: null,
      createdAt: now
    };
  }

  revoke(cameraId: string): { revokedCount: number; revokedAt: string } {
    const now = new Date().toISOString();
    const result = this.db
      .update(cameraCredentials)
      .set({ isActive: false, revokedAt: now })
      .where(and(eq(cameraCredentials.cameraId, cameraId), eq(cameraCredentials.isActive, true)))
      .run();

    this.log.warn('credentials', 'Revoked active SRT credentials for camera', {
      cameraId,
      revokedCount: result.changes
    });

    return { revokedCount: result.changes, revokedAt: now };
  }
}
