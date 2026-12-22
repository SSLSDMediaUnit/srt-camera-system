import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as createClient } from 'socket.io-client';
import { loadConfig } from '@srt/config';
import { SESSION_COOKIE_NAME } from '@srt/shared';
import { buildServer, type ServerContext } from '../apps/server/src/app.js';

function makeTestConfig(tmpDir: string) {
  return loadConfig({
    envFile: path.join(tmpDir, 'nonexistent.env'),
    overrides: {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3199',
      DATABASE_PATH: path.join(tmpDir, 'ws-obs.db'),
      BACKUP_DIR: path.join(tmpDir, 'backups'),
      DASHBOARD_PASSPHRASE: 'ws-test-strong-passphrase',
      SESSION_SECRET: crypto.randomBytes(24).toString('hex'),
      CREDENTIAL_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
      OBS_AUTO_CONNECT: 'false'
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

describe('Socket.IO Security & OBS Managed Resource Safety', () => {
  let tmpDir: string;
  let server: ServerContext;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'srt-ws-test-'));
    server = await buildServer(makeTestConfig(tmpDir));
    const addr = await server.app.listen({ host: '127.0.0.1', port: 0 });
    baseUrl = addr;
  });

  afterEach(async () => {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects unauthenticated Socket.IO connections', async () => {
    const socket = createClient(baseUrl, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false
    });

    const err = await new Promise<Error>((resolve) => {
      socket.on('connect_error', resolve);
      socket.on('connect', () => resolve(new Error('Should not have connected')));
    });

    socket.close();
    expect(err.message).toMatch(/Unauthorized/i);
  });

  it('allows authenticated Socket.IO connections and pushes monitoring:update', async () => {
    const login = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passphrase: 'ws-test-strong-passphrase' }
    });
    const sessionCookie = extractCookie(login.headers['set-cookie'], SESSION_COOKIE_NAME);
    expect(sessionCookie).toBeTruthy();

    const socket = createClient(baseUrl, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: {
        cookie: `${SESSION_COOKIE_NAME}=${sessionCookie}`
      }
    });

    const snapshot = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for monitoring:update')), 5000);
      socket.on('connect_error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      socket.on('monitoring:update', (data: Record<string, unknown>) => {
        clearTimeout(timer);
        resolve(data);
      });
    });

    socket.close();
    expect(snapshot.backendStatus).toBe('ok');
    expect(snapshot.databaseStatus).toBe('ok');
  });

  it('refuses to toggle unmanaged OBS sources and reports reconciliation cleanly offline', async () => {
    const res = await server.services.obs.setSourceEnabled('UNMANAGED_USER_WEBCAM', false);
    expect(res.updated).toBe(false);
    expect(res.reason).toMatch(/not managed/i);

    const reconcile = await server.services.obs.reconcileOnStartup();
    expect(reconcile.checked).toBe(0);
    expect(reconcile.missingInObs).toBe(0);
  });
});
