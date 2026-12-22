import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import type { Server as SocketIOServer } from 'socket.io';
import type { AppConfig } from '@srt/config';
import { getPublicConfigSnapshot } from '@srt/config';
import { createDatabase, runMigrations, seedBuiltInData, type DatabaseHandle } from '@srt/database';
import {
  APP_NAME,
  APP_VERSION,
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  SESSION_COOKIE_NAME,
  formatApiError,
  formatApiSuccess
} from '@srt/shared';
import {
  createCameraSchema,
  createEventSchema,
  createProfileSchema,
  loginSchema,
  networkConfigurationSchema,
  networkTestSchema,
  obsConnectSchema,
  restoreBackupSchema,
  settingsUpdateSchema,
  updateCameraSchema,
  updateEventSchema,
  updateProfileSchema
} from '@srt/validation';
import { ZodError } from 'zod';
import { AppError, forbidden, unauthorized } from './utils/errors.js';
import { LogService, type LogLevel } from './services/log.service.js';
import { AuthService } from './services/auth.service.js';
import { CredentialService } from './services/credential.service.js';
import { CameraService } from './services/camera.service.js';
import { ProfileService } from './services/profile.service.js';
import { TailscaleService } from './services/tailscale.service.js';
import { NetworkService } from './services/network.service.js';
import { SRTService } from './services/srt.service.js';
import { OBSService } from './services/obs.service.js';
import { EventService } from './services/event.service.js';
import { MonitoringService } from './services/monitoring.service.js';
import { BackupService } from './services/backup.service.js';
import { attachSocketIO } from './websocket/index.js';

export interface ServerContext {
  app: FastifyInstance;
  io: SocketIOServer;
  dbHandle: DatabaseHandle;
  services: {
    log: LogService;
    auth: AuthService;
    credentials: CredentialService;
    cameras: CameraService;
    profiles: ProfileService;
    tailscale: TailscaleService;
    network: NetworkService;
    srt: SRTService;
    obs: OBSService;
    events: EventService;
    monitoring: MonitoringService;
    backups: BackupService;
  };
  close: () => Promise<void>;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function parseBody<T>(schema: { parse: (input: unknown) => T }, body: unknown): T {
  return schema.parse(body ?? {});
}

export async function buildServer(config: AppConfig): Promise<ServerContext> {
  const dbHandle = createDatabase(config.DATABASE_PATH);
  runMigrations(dbHandle.sqlite);
  seedBuiltInData(dbHandle.db);

  const log = new LogService(dbHandle.db, config.LOG_LEVEL, [
    config.DASHBOARD_PASSPHRASE,
    config.SESSION_SECRET,
    config.CREDENTIAL_ENCRYPTION_KEY,
    config.OBS_PASSWORD
  ]);

  const auth = new AuthService(
    config.DASHBOARD_PASSPHRASE,
    config.SESSION_SECRET,
    config.SESSION_TTL_HOURS,
    log
  );
  const credentials = new CredentialService(dbHandle.db, config.CREDENTIAL_ENCRYPTION_KEY, log);
  const cameras = new CameraService(dbHandle.db, credentials, log);
  const profiles = new ProfileService(dbHandle.db, log);
  const tailscale = new TailscaleService(log, config.TAILSCALE_CLI_PATH);
  const network = new NetworkService(dbHandle.db, tailscale, log, {
    externalIpLookupUrl: config.PUBLIC_IP_LOOKUP_URL,
    envExternalIpDiscovery: config.ENABLE_EXTERNAL_IP_DISCOVERY,
    defaultPortStart: config.SRT_PORT_RANGE_START,
    defaultPortEnd: config.SRT_PORT_RANGE_END,
    defaultLatencyMs: config.SRT_DEFAULT_LATENCY_MS
  });
  const srt = new SRTService(dbHandle.db, network, log);
  const obs = new OBSService(dbHandle.db, log, {
    host: config.OBS_HOST,
    port: config.OBS_PORT,
    password: config.OBS_PASSWORD
  });
  const events = new EventService(dbHandle.db, profiles, cameras, credentials, network, srt, obs, log);
  const monitoring = new MonitoringService(dbHandle.db, events, obs, network, tailscale, srt, credentials);
  const backups = new BackupService(dbHandle, config.BACKUP_DIR, config.BACKUP_RETENTION_COUNT, log);

  if (config.BACKUP_SCHEDULE_HOURS > 0) {
    backups.startSchedule(config.BACKUP_SCHEDULE_HOURS);
  }

  const allowedOrigins = [
    ...config.DASHBOARD_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
    ...config.DOCS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
    `http://127.0.0.1:${config.PORT}`,
    `http://localhost:${config.PORT}`
  ];

  const app = Fastify({ logger: false, trustProxy: false });

  await app.register(cookie);
  await app.register(cors, {
    origin: allowedOrigins,
    credentials: true
  });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute'
  });

  // Consistent error handling with secret redaction
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError) {
      return reply
        .code(err.statusCode)
        .send(formatApiError(err.code, log.redactText(err.message), err.details));
    }
    if (err instanceof ZodError) {
      return reply.code(400).send(
        formatApiError(
          'VALIDATION_ERROR',
          'Invalid request payload.',
          err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
        )
      );
    }
    const statusCode = (err as { statusCode?: number }).statusCode ?? 500;
    const msg = err instanceof Error ? log.redactText(err.message) : 'Internal server error';
    log.error('http', `Unhandled error: ${msg}`);
    return reply.code(statusCode).send(formatApiError('INTERNAL_ERROR', statusCode >= 500 ? 'Internal server error.' : msg));
  });

  // Auth + CSRF helper hook for protected routes
  const requireAuth = async (req: FastifyRequest, _reply: FastifyReply) => {
    const token = req.cookies[SESSION_COOKIE_NAME];
    const session = auth.getSession(token);
    if (!session) {
      throw unauthorized();
    }
    if (MUTATING_METHODS.has(req.method)) {
      const headerVal = req.headers[CSRF_HEADER_NAME];
      const csrfHeader = Array.isArray(headerVal) ? headerVal[0] : headerVal;
      if (!auth.verifyCsrf(session, csrfHeader)) {
        throw forbidden('Missing or invalid CSRF token.');
      }
    }
  };

  // --- Public System Routes ---
  app.get('/api/system/health', async () => {
    let dbOk = true;
    try {
      dbHandle.sqlite.prepare('SELECT 1').get();
    } catch {
      dbOk = false;
    }
    return formatApiSuccess({
      status: dbOk ? 'ok' : 'degraded',
      service: APP_NAME,
      version: APP_VERSION,
      database: dbOk ? 'ok' : 'error',
      obsConnected: obs.getStatus().connected
    });
  });

  app.get('/api/system/version', async () =>
    formatApiSuccess({ name: APP_NAME, version: APP_VERSION })
  );

  // --- Auth Routes ---
  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const body = parseBody(loginSchema, req.body);
      const { cookieValue, csrfToken, expiresAt } = auth.login(body.passphrase, req.ip);

      reply.setCookie(SESSION_COOKIE_NAME, cookieValue, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.COOKIE_SECURE,
        path: '/',
        expires: expiresAt
      });
      reply.setCookie(CSRF_COOKIE_NAME, csrfToken, {
        httpOnly: false,
        sameSite: 'lax',
        secure: config.COOKIE_SECURE,
        path: '/',
        expires: expiresAt
      });

      return formatApiSuccess({
        authenticated: true,
        expiresAt: expiresAt.toISOString(),
        csrfToken
      });
    }
  );

  app.post('/api/auth/logout', async (req, reply) => {
    auth.logout(req.cookies[SESSION_COOKIE_NAME]);
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    reply.clearCookie(CSRF_COOKIE_NAME, { path: '/' });
    return formatApiSuccess({ authenticated: false });
  });

  app.get('/api/auth/session', async (req) => {
    return formatApiSuccess(auth.getSessionInfo(req.cookies[SESSION_COOKIE_NAME]));
  });

  // --- Protected API scope ---
  await app.register(async (api) => {
    api.addHook('preHandler', requireAuth);

    // Cameras
    api.get('/api/cameras', async () => formatApiSuccess(cameras.list()));

    api.post('/api/cameras', async (req, reply) => {
      const body = parseBody(createCameraSchema, req.body);
      const created = cameras.create(body);
      return reply.code(201).send(formatApiSuccess(created));
    });

    api.get<{ Params: { id: string } }>('/api/cameras/:id', async (req) =>
      formatApiSuccess(cameras.getById(req.params.id))
    );

    api.patch<{ Params: { id: string } }>('/api/cameras/:id', async (req) => {
      const body = parseBody(updateCameraSchema, req.body);
      return formatApiSuccess(cameras.update(req.params.id, body));
    });

    api.delete<{ Params: { id: string } }>('/api/cameras/:id', async (req) => {
      cameras.delete(req.params.id);
      return formatApiSuccess({ deleted: true });
    });

    api.post<{ Params: { id: string } }>('/api/cameras/:id/rotate-credentials', async (req) => {
      cameras.getById(req.params.id);
      const rotated = credentials.rotate(req.params.id, 32);
      return formatApiSuccess({
        cameraId: req.params.id,
        rotatedAt: rotated.rotatedAt,
        hasActiveCredential: true
      });
    });

    api.post<{ Params: { id: string } }>('/api/cameras/:id/revoke-credentials', async (req) => {
      cameras.getById(req.params.id);
      const res = credentials.revoke(req.params.id);
      return formatApiSuccess({
        cameraId: req.params.id,
        ...res,
        hasActiveCredential: false
      });
    });

    api.get<{ Params: { id: string }; Querystring: { eventId?: string } }>(
      '/api/cameras/:id/connection-details',
      async (req, reply) => {
        reply.header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        reply.header('Pragma', 'no-cache');
        const details = await events.getConnectionDetailsForCamera(
          req.params.id,
          req.query.eventId
        );
        return formatApiSuccess(details);
      }
    );

    api.get<{ Params: { id: string } }>('/api/cameras/:id/history', async (req) =>
      formatApiSuccess(cameras.getHistory(req.params.id))
    );

    // Event Profiles
    api.get('/api/profiles', async () => formatApiSuccess(profiles.list()));

    api.post('/api/profiles', async (req, reply) => {
      const body = parseBody(createProfileSchema, req.body);
      return reply.code(201).send(formatApiSuccess(profiles.create(body)));
    });

    api.patch<{ Params: { id: string } }>('/api/profiles/:id', async (req) => {
      const body = parseBody(updateProfileSchema, req.body);
      return formatApiSuccess(profiles.update(req.params.id, body));
    });

    api.delete<{ Params: { id: string } }>('/api/profiles/:id', async (req) => {
      profiles.delete(req.params.id);
      return formatApiSuccess({ deleted: true });
    });

    api.post<{ Params: { id: string } }>('/api/profiles/:id/duplicate', async (req, reply) =>
      reply.code(201).send(formatApiSuccess(profiles.duplicate(req.params.id)))
    );

    // Events
    api.get('/api/events', async () => formatApiSuccess(events.list()));

    api.post('/api/events', async (req, reply) => {
      const body = parseBody(createEventSchema, req.body);
      return reply.code(201).send(formatApiSuccess(await events.create(body)));
    });

    api.get<{ Params: { id: string } }>('/api/events/:id', async (req) =>
      formatApiSuccess(events.getById(req.params.id))
    );

    api.patch<{ Params: { id: string } }>('/api/events/:id', async (req) => {
      const body = parseBody(updateEventSchema, req.body);
      return formatApiSuccess(await events.update(req.params.id, body));
    });

    api.delete<{ Params: { id: string } }>('/api/events/:id', async (req) => {
      events.delete(req.params.id);
      return formatApiSuccess({ deleted: true });
    });

    api.post<{ Params: { id: string } }>('/api/events/:id/start', async (req) =>
      formatApiSuccess(await events.start(req.params.id))
    );

    api.post<{ Params: { id: string } }>('/api/events/:id/stop', async (req) =>
      formatApiSuccess(await events.stop(req.params.id))
    );

    api.post<{ Params: { id: string } }>('/api/events/:id/archive', async (req) =>
      formatApiSuccess(events.archive(req.params.id))
    );

    // OBS
    api.get('/api/obs/status', async () => formatApiSuccess(obs.getStatus()));

    api.post('/api/obs/connect', async (req) => {
      const body = parseBody(obsConnectSchema, req.body);
      return formatApiSuccess(await obs.connect(body));
    });

    api.post('/api/obs/disconnect', async () => formatApiSuccess(await obs.disconnect()));

    api.get('/api/obs/scenes', async () => formatApiSuccess(await obs.getScenes()));

    api.get('/api/obs/sources', async () => formatApiSuccess(await obs.getSources()));

    api.post<{ Params: { name: string }; Body: { enabled?: boolean } }>(
      '/api/obs/sources/:name/enabled',
      async (req) => {
        const enabled = Boolean(req.body?.enabled);
        return formatApiSuccess(await obs.setSourceEnabled(req.params.name, enabled));
      }
    );

    api.post('/api/obs/reconcile', async () =>
      formatApiSuccess(await obs.reconcileOnStartup())
    );

    // Network
    api.get('/api/network/interfaces', async () =>
      formatApiSuccess(network.listInterfaces())
    );

    api.get('/api/network/modes', async () => formatApiSuccess(network.getModes()));

    api.get('/api/network/ports', async () => formatApiSuccess(await srt.listAllocations()));

    api.get('/api/network/status', async () => {
      const cfg = network.getConfiguration();
      const interfaces = network.listInterfaces();
      const lan = network.getRecommendedLanHost(cfg.selectedInterface);
      const ts = await tailscale.getStatus();
      const ports = [cfg.portRangeStart, cfg.portRangeStart + 1, cfg.portRangeStart + 2];
      const firewall = network.getFirewallInstructions(ports);
      return formatApiSuccess({
        config: cfg,
        recommendedLan: lan,
        interfacesCount: interfaces.length,
        tailscale: ts,
        firewall
      });
    });

    api.post('/api/network/configuration', async (req) => {
      const body = parseBody(networkConfigurationSchema, req.body);
      const saved = network.saveConfiguration(body);
      return formatApiSuccess(saved);
    });

    api.post('/api/network/test', async (req) => {
      const body = parseBody(networkTestSchema, req.body);
      const cfg = network.getConfiguration();
      const ports = body.ports ?? [cfg.portRangeStart, cfg.portRangeStart + 1, cfg.portRangeStart + 2];
      const resolved = await network.resolveDestinationForMode(body.mode, {
        manualHost: body.host
      });
      const portChecks = await Promise.all(ports.map((p) => network.checkUdpPortAvailable(p)));
      return formatApiSuccess({
        mode: body.mode,
        destination: resolved.host,
        source: resolved.source,
        warnings: resolved.warnings,
        localPortChecks: portChecks,
        externallyVerified: false,
        note: 'Local UDP bind checks verify port availability on this PC only. They do not verify router forwarding, firewall rules, or remote reachability.'
      });
    });

    // Tailscale (isolated)
    api.get('/api/network/tailscale/status', async () =>
      formatApiSuccess(await tailscale.getStatus())
    );

    api.get('/api/network/tailscale/address', async () => {
      const cfg = network.getConfiguration();
      const result = await tailscale.getPreferredAddress({
        useMagicDns: cfg.tailscaleUseMagicDns,
        manualHost: cfg.tailscaleManualHost
      });
      return formatApiSuccess({
        host: result.host,
        source: result.source,
        ipv4: result.status.ipv4,
        ipv6: result.status.ipv6,
        hostname: result.status.hostname,
        dnsName: result.status.dnsName
      });
    });

    api.post('/api/network/tailscale/diagnostics', async () => {
      const cfg = network.getConfiguration();
      const status = await tailscale.getStatus();
      const portChecks = await Promise.all(
        [cfg.portRangeStart, cfg.portRangeStart + 1, cfg.portRangeStart + 2].map((p) =>
          network.checkUdpPortAvailable(p)
        )
      );
      return formatApiSuccess({
        ...status,
        udpPorts: portChecks.map((p) => ({
          port: p.port,
          status: p.available ? 'available' : 'blocked_or_in_use',
          detail: p.error
        })),
        cameraReachability: 'not_tested',
        note: 'Direct vs relayed status is only reported when explicitly provided by local Tailscale status output; otherwise it is shown as unknown.'
      });
    });

    // Public Internet
    api.get('/api/network/public/address', async () => {
      const activeEvent = events.getActiveEvent();
      const rules = (activeEvent?.cameras ?? [])
        .filter((c) => c.cameraCode && c.srtPort)
        .map((c) => ({ cameraCode: c.cameraCode!, port: c.srtPort! }));
      return formatApiSuccess(await network.getPublicNetworkStatus(rules));
    });

    api.post('/api/network/public/test', async () => {
      const activeEvent = events.getActiveEvent();
      const cfg = network.getConfiguration();
      const rules = (activeEvent?.cameras ?? [])
        .filter((c) => c.cameraCode && c.srtPort)
        .map((c) => ({ cameraCode: c.cameraCode!, port: c.srtPort! }));
      if (rules.length === 0) {
        rules.push(
          { cameraCode: 'SLOT-1', port: cfg.portRangeStart },
          { cameraCode: 'SLOT-2', port: cfg.portRangeStart + 1 },
          { cameraCode: 'SLOT-3', port: cfg.portRangeStart + 2 }
        );
      }
      return formatApiSuccess(await network.getPublicNetworkStatus(rules));
    });

    // Monitoring
    api.get('/api/monitoring/status', async () =>
      formatApiSuccess(await monitoring.getOverview())
    );

    api.get('/api/monitoring/cameras', async () =>
      formatApiSuccess(await monitoring.getCameraStates())
    );

    api.get<{ Querystring: { limit?: string; level?: string; category?: string } }>(
      '/api/monitoring/logs',
      async (req) => {
        const limit = req.query.limit ? Number(req.query.limit) : 100;
        const level = req.query.level as LogLevel | undefined;
        return formatApiSuccess(log.list({ limit, level, category: req.query.category }));
      }
    );

    // System settings & backups
    api.get('/api/system/settings', async () =>
      formatApiSuccess({
        environment: getPublicConfigSnapshot(config),
        networkConfig: network.getConfiguration(),
        databasePath: dbHandle.filePath
      })
    );

    api.patch('/api/system/settings', async (req) => {
      const body = parseBody(settingsUpdateSchema, req.body);
      const updated = network.saveConfiguration({
        ...(body.portRangeStart !== undefined ? { portRangeStart: body.portRangeStart } : {}),
        ...(body.portRangeEnd !== undefined ? { portRangeEnd: body.portRangeEnd } : {}),
        ...(body.defaultLatencyMs !== undefined ? { defaultLatencyMs: body.defaultLatencyMs } : {}),
        ...(body.externalIpDiscoveryEnabled !== undefined
          ? { externalIpDiscoveryEnabled: body.externalIpDiscoveryEnabled }
          : {})
      });
      if (body.backupScheduleHours !== undefined) {
        backups.startSchedule(body.backupScheduleHours);
      }
      return formatApiSuccess({ networkConfig: updated });
    });

    api.get('/api/system/backups', async () => formatApiSuccess(backups.listBackups()));

    api.post('/api/system/backup', async () => {
      const backup = await backups.createBackup('manual');
      return formatApiSuccess(backup);
    });

    api.post('/api/system/restore', async (req) => {
      const body = parseBody(restoreBackupSchema, req.body);
      return formatApiSuccess(backups.restoreBackup(body.filename));
    });

    api.post('/api/system/backups/validate', async (req) => {
      const body = parseBody(restoreBackupSchema, req.body);
      return formatApiSuccess(backups.validateBackup(body.filename));
    });

    api.get('/api/system/diagnostics-export', async (_req, reply) => {
      reply.header('Cache-Control', 'no-store');
      const overview = await monitoring.getOverview();
      const recentLogs = log.list({ limit: 200 });
      const payload = log.redact({
        exportedAt: new Date().toISOString(),
        version: APP_VERSION,
        environment: getPublicConfigSnapshot(config),
        monitoring: overview,
        logs: recentLogs,
        note: 'All credentials, passphrases, encryption keys, and tokens are redacted or excluded.'
      });
      return formatApiSuccess(payload);
    });
  });

  // Serve built docs at /docs if present
  const docsDist = path.resolve(process.cwd(), '../docs/dist');
  const rootDocsDist = path.resolve(process.cwd(), 'apps/docs/dist');
  const resolvedDocsDist = fs.existsSync(docsDist)
    ? docsDist
    : fs.existsSync(rootDocsDist)
      ? rootDocsDist
      : null;

  if (resolvedDocsDist) {
    await app.register(fastifyStatic, {
      root: resolvedDocsDist,
      prefix: '/docs/',
      decorateReply: false
    });
  }

  // Serve built dashboard at / if present
  const dashDist = path.resolve(process.cwd(), '../dashboard/dist');
  const rootDashDist = path.resolve(process.cwd(), 'apps/dashboard/dist');
  const resolvedDashDist = fs.existsSync(dashDist)
    ? dashDist
    : fs.existsSync(rootDashDist)
      ? rootDashDist
      : null;

  if (resolvedDashDist) {
    await app.register(fastifyStatic, {
      root: resolvedDashDist,
      prefix: '/'
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.code(404).send(formatApiError('NOT_FOUND', `Route ${req.method} ${req.url} not found.`));
      }
      if (req.url.startsWith('/docs') && resolvedDocsDist) {
        return reply.sendFile('index.html', resolvedDocsDist);
      }
      return reply.sendFile('index.html', resolvedDashDist);
    });
  }

  await app.ready();
  const io = attachSocketIO(app, auth, monitoring, log, allowedOrigins);

  if (config.OBS_AUTO_CONNECT) {
    void obs.connect().then(() => obs.reconcileOnStartup());
  }

  monitoring.startPolling(5000);

  return {
    app,
    io,
    dbHandle,
    services: {
      log,
      auth,
      credentials,
      cameras,
      profiles,
      tailscale,
      network,
      srt,
      obs,
      events,
      monitoring,
      backups
    },
    close: async () => {
      monitoring.stopPolling();
      backups.stopSchedule();
      await obs.disconnect();
      io.close();
      await app.close();
      dbHandle.close();
    }
  };
}
