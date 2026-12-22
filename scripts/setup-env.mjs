import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const envPath = path.resolve('.env');
const examplePath = path.resolve('.env.example');

if (fs.existsSync(envPath)) {
  console.log('.env already exists — refusing to overwrite.');
  process.exit(0);
}

const example = fs.readFileSync(examplePath, 'utf8');
const passphrase = `SRT-${crypto.randomBytes(6).toString('hex')}`;
const sessionSecret = crypto.randomBytes(32).toString('base64url');
const encryptionKey = crypto.randomBytes(32).toString('hex');

const populated = example
  .replace('DASHBOARD_PASSPHRASE=replace-with-strong-passphrase', `DASHBOARD_PASSPHRASE=${passphrase}`)
  .replace('SESSION_SECRET=replace-with-long-random-secret-at-least-32-chars', `SESSION_SECRET=${sessionSecret}`)
  .replace('CREDENTIAL_ENCRYPTION_KEY=replace-with-64-char-hex-key-generated-by-npm-keygen', `CREDENTIAL_ENCRYPTION_KEY=${encryptionKey}`);

fs.writeFileSync(envPath, populated, 'utf8');

console.log('Created .env with freshly generated secrets.');
console.log(`Initial DASHBOARD_PASSPHRASE: ${passphrase}`);
console.log('IMPORTANT: Back up CREDENTIAL_ENCRYPTION_KEY separately from SQLite backups.');
