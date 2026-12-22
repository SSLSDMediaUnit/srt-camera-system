import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dbPath = path.resolve(process.env.DATABASE_PATH ?? './data/srt-camera-system.db');
const backupDir = path.resolve(process.env.BACKUP_DIR ?? './backups');

if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}`);
  process.exit(1);
}

fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const filename = `srt-camera-system-cli-${stamp}.db`;
const target = path.join(backupDir, filename);

fs.copyFileSync(dbPath, target);
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');

fs.writeFileSync(
  `${target}.meta.json`,
  JSON.stringify(
    {
      filename,
      createdAt: new Date().toISOString(),
      sha256,
      note: 'CREDENTIAL_ENCRYPTION_KEY is intentionally excluded and must be backed up separately.'
    },
    null,
    2
  )
);

console.log(`Backup written to ${target}`);
console.log(`SHA-256: ${sha256}`);
