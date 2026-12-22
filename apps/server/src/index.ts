import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '@srt/config';
import { buildServer } from './app.js';

async function main() {
  const candidates = [
    process.env.ENV_FILE,
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env')
  ].filter((p): p is string => Boolean(p));

  const envFile = candidates.find((p) => fs.existsSync(p));
  const rawConfig = loadConfig({ envFile });
  const baseDir = envFile ? path.dirname(envFile) : process.cwd();
  const config = {
    ...rawConfig,
    DATABASE_PATH:
      rawConfig.DATABASE_PATH === ':memory:' || path.isAbsolute(rawConfig.DATABASE_PATH)
        ? rawConfig.DATABASE_PATH
        : path.resolve(baseDir, rawConfig.DATABASE_PATH),
    BACKUP_DIR: path.isAbsolute(rawConfig.BACKUP_DIR)
      ? rawConfig.BACKUP_DIR
      : path.resolve(baseDir, rawConfig.BACKUP_DIR)
  };

  const server = await buildServer(config);
  await server.app.listen({ host: config.HOST, port: config.PORT });

  server.services.log.info('server', `SRT Camera System running on http://${config.HOST}:${config.PORT}`, {
    env: config.NODE_ENV,
    host: config.HOST,
    port: config.PORT
  });

  if (config.HOST === '0.0.0.0') {
    server.services.log.warn(
      'security',
      'Server is bound to 0.0.0.0 for LAN/Tailscale access. Ensure strong DASHBOARD_PASSPHRASE, firewall rules, and never expose OBS WebSocket (4455).'
    );
  }

  const shutdown = async (signal: string) => {
    server.services.log.info('server', `Shutting down on ${signal}...`);
    await server.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[FATAL] Failed to start SRT Camera System:', err instanceof Error ? err.message : err);
  process.exit(1);
});
