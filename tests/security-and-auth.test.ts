import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '@srt/config';
import { redactString, redactUnknown, CSRF_HEADER_NAME, SESSION_COOKIE_NAME } from '@srt/shared';
import { buildServer, type ServerContext } from '../apps/server/src/app.js';

function makeTestConfig(tmpDir: string) {
  return loadConfig({
    envFile: path.join(tmpDir, 'nonexistent.env'),
    overrides: {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3100',
      DATABASE_PATH: path.join(tmpDir, 'test.db'),
      BACKUP_DIR: path.join(tmpDir, 'backups'),
      DASHBOARD_PASSPHRASE: 'super-strong-test-passphrase',
      SESSION_SECRET: crypto.randomBytes(24).toString('hex'),
      CREDENTIAL_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
      OBS_AUTO_CONNECT: 'false',
      LOG_LEVEL: 'debug'
    }
  });
}

function extractCookie(setCookie: string | string[] | undefined, name: string): string | undefined {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const header of list) {
    const first = header.split(';')[0];
    if (first.startsWith(`${name}=`)) return first.slice(name.length + 1);
  }
  return undefined;
}

describe('Security, Authentication & Redaction', () => {
  let tmpDir: string;
  let server: ServerContext;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'srt-sec-test-'));
    server = await buildServer(makeTestConfig(tmpDir));
  });

  afterEach(async () => {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects unauthenticated access to protected endpoints', async () => {
    const res = await server.app.inject({ method: 'GET', url: '/api/cameras' });
    expect(res.statusCode).toBe(401);
  });

  it('allows public health and version routes without authentication', async () => {
    const health = await server.app.inject({ method: 'GET', url: '/api/system/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().data.status).toBe('ok');

    const version = await server.app.inject({ method: 'GET', url: '/api/system/version' });
    expect(version.statusCode).toBe(200);
  });

  it('enforces passphrase auth, HTTP-only session cookie, CSRF token, and logout', async () => {
    const bad = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passphrase: 'wrong-passphrase-value' }
    });
    expect(bad.statusCode).toBe(401);

    const login = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passphrase: 'super-strong-test-passphrase' }
    });
    expect(login.statusCode).toBe(200);
    const body = login.json();
    expect(body.data.authenticated).toBe(true);
    const csrfToken = body.data.csrfToken as string;
    const sessionCookie = extractCookie(login.headers['set-cookie'], SESSION_COOKIE_NAME);
    expect(sessionCookie).toBeTruthy();

    // Missing CSRF on mutating request must be denied
    const noCsrf = await server.app.inject({
      method: 'POST',
      url: '/api/cameras',
      headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionCookie}` },
      payload: { name: 'Cam 1', username: 'cam_01' }
    });
    expect(noCsrf.statusCode).toBe(403);

    // Valid CSRF succeeds
    const okCreate = await server.app.inject({
      method: 'POST',
      url: '/api/cameras',
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${sessionCookie}`,
        [CSRF_HEADER_NAME]: csrfToken
      },
      payload: { name: 'Cam 1', username: 'cam_01' }
    });
    expect(okCreate.statusCode).toBe(201);
    const cameraId = okCreate.json().data.id as string;

    // Connection details must include no-store cache headers
    const details = await server.app.inject({
      method: 'GET',
      url: `/api/cameras/${cameraId}/connection-details`,
      headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionCookie}` }
    });
    expect(details.statusCode).toBe(200);
    expect(String(details.headers['cache-control'])).toContain('no-store');

    // Logout invalidates session
    await server.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionCookie}` }
    });
    const afterLogout = await server.app.inject({
      method: 'GET',
      url: '/api/cameras',
      headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionCookie}` }
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('encrypts camera credentials with AES-256-GCM and rejects tampered ciphertext', () => {
    const creds = server.services.credentials;
    const encrypted = creds.encrypt('my-secret-srt-passphrase-123');
    expect(encrypted.encryptedPassphrase).not.toContain('my-secret-srt-passphrase-123');

    const decrypted = creds.decrypt(
      encrypted.encryptedPassphrase,
      encrypted.iv,
      encrypted.authTag
    );
    expect(decrypted).toBe('my-secret-srt-passphrase-123');

    // Flip a character in authTag to confirm integrity verification fails
    const badTag = Buffer.from(encrypted.authTag, 'base64');
    badTag[0] ^= 0xff;
    expect(() =>
      creds.decrypt(encrypted.encryptedPassphrase, encrypted.iv, badTag.toString('base64'))
    ).toThrow();
  });

  it('redacts secrets in URLs, strings, and nested diagnostic objects', () => {
    const url = 'srt://100.64.0.10:9001?mode=caller&passphrase=TOP_SECRET_VALUE&pbkeylen=32';
    expect(redactString(url)).not.toContain('TOP_SECRET_VALUE');
    expect(redactString(url)).toContain('passphrase=[REDACTED]');

    const obj = redactUnknown({
      camera: 'CAM-0001',
      passphrase: 'secret-value',
      nested: { obs_password: 'obs-pw', url }
    }) as Record<string, any>;
    expect(obj.passphrase).toBe('[REDACTED]');
    expect(obj.nested.obs_password).toBe('[REDACTED]');
    expect(obj.nested.url).not.toContain('TOP_SECRET_VALUE');
  });

  it('rejects identical DASHBOARD_PASSPHRASE and SESSION_SECRET', () => {
    expect(() =>
      loadConfig({
        envFile: path.join(tmpDir, 'missing.env'),
        overrides: {
          DASHBOARD_PASSPHRASE: 'identical-value-123456',
          SESSION_SECRET: 'identical-value-123456',
          CREDENTIAL_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex')
        }
      })
    ).toThrow(/different/i);
  });
});
