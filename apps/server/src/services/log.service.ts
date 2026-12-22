import crypto from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import { redactString, redactUnknown, type SystemLogDTO } from '@srt/shared';
import { systemLogs, type DrizzleDB } from '@srt/database';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

export class LogService {
  private readonly secrets = new Set<string>();
  private readonly minLevel: LogLevel;

  constructor(
    private readonly db: DrizzleDB,
    minLevel: LogLevel = 'info',
    initialSecrets: string[] = []
  ) {
    this.minLevel = minLevel;
    for (const s of initialSecrets) this.registerSecret(s);
  }

  registerSecret(secret: string | null | undefined): void {
    if (secret && secret.length >= 4) {
      this.secrets.add(secret);
    }
  }

  redact<T>(input: T): T {
    return redactUnknown(input, [...this.secrets]) as T;
  }

  redactText(input: string): string {
    return redactString(input, [...this.secrets]);
  }

  write(
    level: LogLevel,
    category: string,
    message: string,
    metadata?: Record<string, unknown>
  ): void {
    if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[this.minLevel]) return;

    const safeMessage = this.redactText(message);
    const safeMeta = metadata ? (this.redact(metadata) as Record<string, unknown>) : null;
    const now = new Date().toISOString();

    try {
      this.db
        .insert(systemLogs)
        .values({
          id: crypto.randomUUID(),
          level,
          category,
          message: safeMessage,
          metadataJson: safeMeta ? JSON.stringify(safeMeta) : null,
          createdAt: now
        })
        .run();
    } catch {
      // Never crash callers if logging to DB fails
    }

    if (process.env.NODE_ENV !== 'test') {
      const prefix = `[${now}] [${level.toUpperCase()}] [${category}]`;
      const out = `${prefix} ${safeMessage}`;
      if (level === 'error') console.error(out);
      else if (level === 'warn') console.warn(out);
      else console.log(out);
    }
  }

  debug(category: string, message: string, metadata?: Record<string, unknown>) {
    this.write('debug', category, message, metadata);
  }

  info(category: string, message: string, metadata?: Record<string, unknown>) {
    this.write('info', category, message, metadata);
  }

  warn(category: string, message: string, metadata?: Record<string, unknown>) {
    this.write('warn', category, message, metadata);
  }

  error(category: string, message: string, metadata?: Record<string, unknown>) {
    this.write('error', category, message, metadata);
  }

  list(options?: { limit?: number; level?: LogLevel; category?: string }): SystemLogDTO[] {
    const limit = Math.min(Math.max(options?.limit ?? 100, 1), 500);
    let rows = this.db
      .select()
      .from(systemLogs)
      .orderBy(desc(systemLogs.createdAt))
      .limit(limit)
      .all();

    if (options?.level) {
      rows = rows.filter((r) => r.level === options.level);
    }
    if (options?.category) {
      rows = rows.filter((r) => r.category === options.category);
    }

    return rows.map((row) => ({
      id: row.id,
      level: row.level as LogLevel,
      category: row.category,
      message: row.message,
      metadata: row.metadataJson ? (JSON.parse(row.metadataJson) as Record<string, unknown>) : null,
      createdAt: row.createdAt
    }));
  }

  pruneOlderThan(keepCount = 2000): number {
    const rows = this.db
      .select({ id: systemLogs.id })
      .from(systemLogs)
      .orderBy(desc(systemLogs.createdAt))
      .all();

    if (rows.length <= keepCount) return 0;
    const toDelete = rows.slice(keepCount);
    for (const r of toDelete) {
      this.db.delete(systemLogs).where(eq(systemLogs.id, r.id)).run();
    }
    return toDelete.length;
  }
}
