import dotenv from 'dotenv';
import { z } from 'zod';
import crypto from 'node:crypto';
import path from 'node:path';

const envBoolean = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    return val.toLowerCase() === 'true' || val === '1';
  });

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DASHBOARD_ORIGIN: z.string().default('http://127.0.0.1:5173'),
  DOCS_ORIGIN: z.string().default('http://127.0.0.1:4321'),

  DATABASE_PATH: z.string().min(1).default('./data/srt-camera-system.db'),
  BACKUP_DIR: z.string().min(1).default('./backups'),
  BACKUP_RETENTION_COUNT: z.coerce.number().int().min(1).max(365).default(14),
  BACKUP_SCHEDULE_HOURS: z.coerce.number().int().min(0).max(168).default(0),

  DASHBOARD_PASSPHRASE: z.string().min(8, 'DASHBOARD_PASSPHRASE must be at least 8 characters'),
  SESSION_SECRET: z.string().min(16, 'SESSION_SECRET must be at least 16 characters'),
  SESSION_TTL_HOURS: z.coerce.number().min(0.25).max(168).default(12),
  COOKIE_SECURE: envBoolean.default(false),

  CREDENTIAL_ENCRYPTION_KEY: z
    .string()
    .min(32, 'CREDENTIAL_ENCRYPTION_KEY must be a 32-byte key (64 hex chars or base64)'),

  OBS_HOST: z.string().min(1).default('127.0.0.1'),
  OBS_PORT: z.coerce.number().int().min(1).max(65535).default(4455),
  OBS_PASSWORD: z.string().default(''),
  OBS_AUTO_CONNECT: envBoolean.default(false),

  SRT_PORT_RANGE_START: z.coerce.number().int().min(1024).max(65534).default(9001),
  SRT_PORT_RANGE_END: z.coerce.number().int().min(1025).max(65535).default(9099),
  SRT_DEFAULT_LATENCY_MS: z.coerce.number().int().min(20).max(8000).default(120),

  ENABLE_EXTERNAL_IP_DISCOVERY: envBoolean.default(false),
  PUBLIC_IP_LOOKUP_URL: z.string().url().default('https://api.ipify.org?format=json'),

  TAILSCALE_CLI_PATH: z.string().optional().default(''),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info')
});

export type AppConfig = z.infer<typeof envSchema>;

export function parseEncryptionKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === 32) {
    return b64;
  }
  // Reject weak/ambiguous keys in production; derive deterministically only if length >= 32
  if (trimmed.length >= 32) {
    return crypto.createHash('sha256').update(trimmed).digest();
  }
  throw new Error(
    'Invalid CREDENTIAL_ENCRYPTION_KEY: provide 64 hex characters or 32-byte base64.'
  );
}

export function loadConfig(options?: { envFile?: string; overrides?: Partial<NodeJS.ProcessEnv> }): AppConfig {
  const envFile = options?.envFile ?? path.resolve(process.cwd(), '.env');
  dotenv.config({ path: envFile });

  const source = { ...process.env, ...(options?.overrides ?? {}) };
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  const cfg = parsed.data;
  if (cfg.DASHBOARD_PASSPHRASE === cfg.SESSION_SECRET) {
    throw new Error('SESSION_SECRET must be different from DASHBOARD_PASSPHRASE.');
  }
  if (cfg.SRT_PORT_RANGE_START >= cfg.SRT_PORT_RANGE_END) {
    throw new Error('SRT_PORT_RANGE_START must be less than SRT_PORT_RANGE_END.');
  }
  // Validate encryption key eagerly
  parseEncryptionKey(cfg.CREDENTIAL_ENCRYPTION_KEY);

  return cfg;
}

export function getPublicConfigSnapshot(cfg: AppConfig) {
  return {
    nodeEnv: cfg.NODE_ENV,
    host: cfg.HOST,
    port: cfg.PORT,
    obsHost: cfg.OBS_HOST,
    obsPort: cfg.OBS_PORT,
    obsPasswordConfigured: cfg.OBS_PASSWORD.length > 0,
    obsAutoConnect: cfg.OBS_AUTO_CONNECT,
    srtPortRangeStart: cfg.SRT_PORT_RANGE_START,
    srtPortRangeEnd: cfg.SRT_PORT_RANGE_END,
    srtDefaultLatencyMs: cfg.SRT_DEFAULT_LATENCY_MS,
    sessionTtlHours: cfg.SESSION_TTL_HOURS,
    cookieSecure: cfg.COOKIE_SECURE,
    backupRetentionCount: cfg.BACKUP_RETENTION_COUNT,
    backupScheduleHours: cfg.BACKUP_SCHEDULE_HOURS,
    externalIpDiscoveryEnabled: cfg.ENABLE_EXTERNAL_IP_DISCOVERY,
    logLevel: cfg.LOG_LEVEL
  };
}
