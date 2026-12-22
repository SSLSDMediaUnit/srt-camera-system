import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseHandle } from '@srt/database';
import { APP_VERSION, type BackupRecordDTO } from '@srt/shared';
import { badRequest, notFound } from '../utils/errors.js';
import type { LogService } from './log.service.js';

export class BackupService {
  private readonly backupDir: string;
  private scheduleTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly dbHandle: DatabaseHandle,
    backupDir: string,
    private readonly retentionCount: number,
    private readonly log: LogService
  ) {
    this.backupDir = path.resolve(backupDir);
    fs.mkdirSync(this.backupDir, { recursive: true });
  }

  private sha256File(filePath: string): string {
    const hash = crypto.createHash('sha256');
    hash.update(fs.readFileSync(filePath));
    return hash.digest('hex');
  }

  private safeResolve(filename: string): string {
    if (!/^[a-zA-Z0-9._-]+\.db$/.test(filename)) {
      throw badRequest('Invalid backup filename.');
    }
    const resolved = path.resolve(this.backupDir, filename);
    if (!resolved.startsWith(this.backupDir + path.sep)) {
      throw badRequest('Backup path traversal denied.');
    }
    return resolved;
  }

  async createBackup(label = 'manual'): Promise<BackupRecordDTO> {
    fs.mkdirSync(this.backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'backup';
    const filename = `srt-camera-system-${safeLabel}-${stamp}.db`;
    const targetPath = path.join(this.backupDir, filename);

    // Safe online SQLite backup (WAL-consistent)
    await this.dbHandle.sqlite.backup(targetPath);

    const sha256 = this.sha256File(targetPath);
    const stats = fs.statSync(targetPath);

    // Sidecar metadata never includes encryption keys or unencrypted secrets
    const metaPath = `${targetPath}.meta.json`;
    fs.writeFileSync(
      metaPath,
      JSON.stringify(
        {
          filename,
          version: APP_VERSION,
          createdAt: new Date().toISOString(),
          sizeBytes: stats.size,
          sha256,
          note: 'CREDENTIAL_ENCRYPTION_KEY is intentionally excluded and must be backed up separately.'
        },
        null,
        2
      )
    );

    this.pruneOldBackups();
    this.log.info('backup', 'Created SQLite backup', { filename, sizeBytes: stats.size });

    return {
      filename,
      sizeBytes: stats.size,
      createdAt: new Date().toISOString(),
      sha256,
      includesConfigMetadata: true
    };
  }

  listBackups(): BackupRecordDTO[] {
    if (!fs.existsSync(this.backupDir)) return [];
    const files = fs
      .readdirSync(this.backupDir)
      .filter((f) => f.endsWith('.db'))
      .sort()
      .reverse();

    return files.map((filename) => {
      const fullPath = path.join(this.backupDir, filename);
      const stats = fs.statSync(fullPath);
      const metaPath = `${fullPath}.meta.json`;
      let sha256 = '';
      let createdAt = stats.mtime.toISOString();
      let includesConfigMetadata = false;

      if (fs.existsSync(metaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as {
            sha256?: string;
            createdAt?: string;
          };
          sha256 = meta.sha256 ?? '';
          if (meta.createdAt) createdAt = meta.createdAt;
          includesConfigMetadata = true;
        } catch {
          // ignore malformed meta
        }
      }
      if (!sha256) sha256 = this.sha256File(fullPath);

      return {
        filename,
        sizeBytes: stats.size,
        createdAt,
        sha256,
        includesConfigMetadata
      };
    });
  }

  validateBackup(filename: string): { valid: boolean; sha256: string; reason?: string } {
    const filePath = this.safeResolve(filename);
    if (!fs.existsSync(filePath)) {
      throw notFound(`Backup '${filename}' not found.`);
    }

    const stats = fs.statSync(filePath);
    if (stats.size < 4096) {
      return { valid: false, sha256: '', reason: 'Backup file is too small to be a valid SQLite database.' };
    }

    // Verify SQLite magic header
    const header = Buffer.alloc(16);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, header, 0, 16, 0);
    fs.closeSync(fd);
    if (!header.toString('utf8').startsWith('SQLite format 3')) {
      return { valid: false, sha256: '', reason: 'File does not contain a valid SQLite header.' };
    }

    const actualSha = this.sha256File(filePath);
    const metaPath = `${filePath}.meta.json`;
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { sha256?: string };
        if (meta.sha256 && meta.sha256 !== actualSha) {
          return { valid: false, sha256: actualSha, reason: 'Checksum mismatch against backup metadata.' };
        }
      } catch {
        // continue with header check
      }
    }

    return { valid: true, sha256: actualSha };
  }

  restoreBackup(filename: string): { restoredFrom: string; safetyBackup: string } {
    const validation = this.validateBackup(filename);
    if (!validation.valid) {
      throw badRequest(`Backup validation failed: ${validation.reason}`);
    }

    const sourcePath = this.safeResolve(filename);
    const dbPath = this.dbHandle.filePath;
    if (dbPath === ':memory:') {
      throw badRequest('Cannot restore into an in-memory database.');
    }

    // Save a safety copy of the current DB before overwriting
    const safetyFilename = `pre-restore-${Date.now()}.db`;
    const safetyPath = path.join(this.backupDir, safetyFilename);
    fs.copyFileSync(dbPath, safetyPath);

    // Checkpoint and overwrite cleanly
    this.dbHandle.sqlite.pragma('wal_checkpoint(TRUNCATE)');
    fs.copyFileSync(sourcePath, dbPath);

    this.log.warn('backup', 'Restored SQLite database from backup (restart recommended)', {
      restoredFrom: filename,
      safetyBackup: safetyFilename
    });

    return { restoredFrom: filename, safetyBackup: safetyFilename };
  }

  pruneOldBackups(): number {
    const files = fs
      .readdirSync(this.backupDir)
      .filter((f) => f.endsWith('.db') && !f.startsWith('pre-restore-'))
      .sort()
      .reverse();

    let removed = 0;
    for (const old of files.slice(this.retentionCount)) {
      const fullPath = path.join(this.backupDir, old);
      try {
        fs.unlinkSync(fullPath);
        const metaPath = `${fullPath}.meta.json`;
        if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
        removed += 1;
      } catch {
        // ignore
      }
    }
    return removed;
  }

  startSchedule(hours: number): void {
    this.stopSchedule();
    if (!hours || hours <= 0) return;
    const ms = hours * 60 * 60 * 1000;
    this.scheduleTimer = setInterval(() => {
      void this.createBackup('scheduled').catch((err) => {
        this.log.error('backup', 'Scheduled backup failed', {
          error: err instanceof Error ? err.message : String(err)
        });
      });
    }, ms);
    this.scheduleTimer.unref?.();
  }

  stopSchedule(): void {
    if (this.scheduleTimer) {
      clearInterval(this.scheduleTimer);
      this.scheduleTimer = null;
    }
  }
}
