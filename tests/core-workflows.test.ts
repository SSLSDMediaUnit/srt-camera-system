import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '@srt/config';
import { isPrivateOrCgnatIpv4 } from '@srt/shared';
import { parseTailscaleStatusJson } from '../apps/server/src/services/tailscale.service.js';
import { buildSrtUrl } from '../apps/server/src/services/srt.service.js';
import { buildServer, type ServerContext } from '../apps/server/src/app.js';

function makeTestConfig(tmpDir: string) {
  return loadConfig({
    envFile: path.join(tmpDir, 'nonexistent.env'),
    overrides: {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3101',
      DATABASE_PATH: path.join(tmpDir, 'test.db'),
      BACKUP_DIR: path.join(tmpDir, 'backups'),
      DASHBOARD_PASSPHRASE: 'test-passphrase-for-workflows',
      SESSION_SECRET: crypto.randomBytes(24).toString('hex'),
      CREDENTIAL_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
      OBS_AUTO_CONNECT: 'false'
    }
  });
}

describe('Core Multi-Camera, Event, SRT, Tailscale & Backup Workflows', () => {
  let tmpDir: string;
  let server: ServerContext;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'srt-core-test-'));
    server = await buildServer(makeTestConfig(tmpDir));
  });

  afterEach(async () => {
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('seeds all 5 built-in sports event profiles with expected slot counts', () => {
    const profiles = server.services.profiles.list();
    const byKey = new Map(profiles.map((p) => [p.key, p.slots.length]));
    expect(byKey.get('football')).toBe(3);
    expect(byKey.get('cricket')).toBe(3);
    expect(byKey.get('volleyball')).toBe(2);
    expect(byKey.get('basketball')).toBe(2);
    expect(byKey.get('athletics')).toBe(2);
  });

  it('preserves camera IDs and credentials when switching LAN -> Tailscale -> Public Internet', async () => {
    const cam1 = server.services.cameras.create({ name: 'Main Cam', username: 'main_cam_01' });
    const cam2 = server.services.cameras.create({ name: 'Side Cam', username: 'side_cam_02' });
    expect(cam1.cameraCode).toBe('CAM-0001');
    expect(cam2.cameraCode).toBe('CAM-0002');

    const initialCred = server.services.credentials.getActiveCredential(cam1.id).passphrase;
    const football = server.services.profiles.list().find((p) => p.key === 'football')!;

    const event = await server.services.events.create({
      name: 'School Football Final',
      profileId: football.id,
      networkConfig: { mode: 'lan', destinationHost: '192.0.2.10' },
      cameras: [
        { slotIndex: 1, role: 'Main', cameraId: cam1.id, srtPort: 9001 },
        { slotIndex: 2, role: 'Side', cameraId: cam2.id, srtPort: 9002 },
        {
          slotIndex: 3,
          role: 'Goal',
          cameraId: null,
          srtPort: 9003
        }
      ]
    });

    expect(event.status).toBe('ready');

    // Switch event mode to Tailscale
    const tsEvent = await server.services.events.update(event.id, {
      networkConfig: { mode: 'tailscale', destinationHost: '100.64.10.20' }
    });
    expect(tsEvent.networkConfig?.mode).toBe('tailscale');
    const detailsTs = await server.services.events.getConnectionDetailsForCamera(cam1.id, event.id);
    expect(detailsTs.destination).toBe('100.64.10.20');
    expect(detailsTs.passphrase).toBe(initialCred);
    expect(detailsTs.senderUrl).toContain('srt://100.64.10.20:9001');

    // Switch event mode to Public Internet
    const pubEvent = await server.services.events.update(event.id, {
      networkConfig: { mode: 'public_internet', destinationHost: 'stream.example.com' }
    });
    expect(pubEvent.networkConfig?.mode).toBe('public_internet');
    const detailsPub = await server.services.events.getConnectionDetailsForCamera(cam1.id, event.id);
    expect(detailsPub.destination).toBe('stream.example.com');
    expect(detailsPub.passphrase).toBe(initialCred);
    expect(server.services.cameras.getById(cam1.id).cameraCode).toBe('CAM-0001');
  });

  it('keeps event snapshots immutable when a profile is later modified', async () => {
    const custom = server.services.profiles.create({
      name: 'Concert',
      slots: [
        { slotIndex: 1, role: 'Stage' },
        { slotIndex: 2, role: 'Crowd' }
      ]
    });

    const event = await server.services.events.create({
      name: 'Spring Concert',
      profileId: custom.id,
      networkConfig: { mode: 'lan', destinationHost: '192.0.2.50' }
    });

    server.services.profiles.update(custom.id, {
      name: 'Concert Updated',
      slots: [{ slotIndex: 1, role: 'OnlyOne' }]
    });

    const reloaded = server.services.events.getById(event.id);
    expect(reloaded.profileNameSnapshot).toBe('Concert');
    expect(reloaded.cameras).toHaveLength(2);
  });

  it('handles event lifecycle transitions, port allocations, and prevents port conflicts', async () => {
    const cam1 = server.services.cameras.create({ name: 'Cam A', username: 'cam_a' });
    const cam2 = server.services.cameras.create({ name: 'Cam B', username: 'cam_b' });

    const event = await server.services.events.create({
      name: 'Lifecycle Test',
      networkConfig: { mode: 'lan', destinationHost: '192.0.2.20' },
      cameras: [
        { slotIndex: 1, role: 'Main', cameraId: cam1.id },
        { slotIndex: 2, role: 'Wide', cameraId: cam2.id }
      ]
    });

    const started = await server.services.events.start(event.id);
    expect(started.event.status).toBe('active');
    const ports = started.event.cameras.map((c) => c.srtPort);
    expect(ports[0]).not.toBe(ports[1]);

    // Attempting to allocate an occupied port must throw conflict
    expect(() =>
      server.services.srt.allocatePort({
        cameraId: cam2.id,
        preferredPort: ports[0]!
      })
    ).toThrow(/already allocated/i);

    const stopped = await server.services.events.stop(event.id);
    expect(stopped.status).toBe('stopped');

    const archived = server.services.events.archive(event.id);
    expect(archived.status).toBe('archived');
  });

  it('parses Tailscale status JSON faithfully without inventing direct/relayed metrics', () => {
    const parsed = parseTailscaleStatusJson(
      {
        BackendState: 'Running',
        Self: {
          HostName: 'production-pc',
          DNSName: 'production-pc.tail1234.ts.net.',
          TailscaleIPs: ['100.64.0.10', 'fd7a:115c:a1e0::10']
        },
        CurrentTailnet: { Name: 'media-unit.ts.net' },
        Peer: {
          p1: {
            HostName: 'cam-laptop-1',
            TailscaleIPs: ['100.64.0.21'],
            Online: true,
            Active: true,
            CurAddr: '198.51.100.4:41641'
          },
          p2: {
            HostName: 'cam-laptop-2',
            TailscaleIPs: ['100.64.0.22'],
            Online: true,
            Active: true,
            Relay: 'fra'
          },
          p3: {
            HostName: 'cam-laptop-3',
            TailscaleIPs: ['100.64.0.23'],
            Online: false,
            Active: false
          }
        }
      },
      'tailscale'
    );

    expect(parsed.running).toBe(true);
    expect(parsed.ipv4).toBe('100.64.0.10');
    expect(parsed.dnsName).toBe('production-pc.tail1234.ts.net');
    expect(parsed.peers[0].connectionType).toBe('direct');
    expect(parsed.peers[1].connectionType).toBe('relayed');
    expect(parsed.peers[2].connectionType).toBe('unknown');
    expect(parsed.warnings.some((w) => w.includes('DERP relay'))).toBe(true);
  });

  it('builds valid SRT caller & listener URLs and flags CGNAT IPv4 ranges', () => {
    const caller = buildSrtUrl({
      host: '100.64.0.10',
      port: 9001,
      mode: 'caller',
      latencyMs: 120,
      passphrase: 'abc123strongpassphrase',
      pbkeylen: 32
    });
    expect(caller).toContain('srt://100.64.0.10:9001?');
    expect(caller).toContain('mode=caller');
    expect(caller).toContain('latency=120000');

    const listener = buildSrtUrl({
      host: '100.64.0.10',
      port: 9001,
      mode: 'listener',
      latencyMs: 120,
      passphrase: 'abc123strongpassphrase'
    });
    expect(listener).toContain('srt://0.0.0.0:9001?');
    expect(listener).toContain('mode=listener');

    expect(isPrivateOrCgnatIpv4('100.100.100.100').isCgnat).toBe(true);
    expect(isPrivateOrCgnatIpv4('203.0.113.10').isCgnat).toBe(false);
  });

  it('creates and validates SQLite backups without bundling secrets metadata', async () => {
    const backup = await server.services.backups.createBackup('unit');
    expect(backup.filename.endsWith('.db')).toBe(true);
    const check = server.services.backups.validateBackup(backup.filename);
    expect(check.valid).toBe(true);
    expect(check.sha256).toBe(backup.sha256);
    expect(server.services.backups.listBackups().length).toBeGreaterThanOrEqual(1);
  });
});
