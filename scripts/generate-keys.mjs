import crypto from 'node:crypto';

const sessionSecret = crypto.randomBytes(32).toString('base64url');
const encryptionKey = crypto.randomBytes(32).toString('hex');

console.log('# Generated secrets for .env (store CREDENTIAL_ENCRYPTION_KEY separately too!)');
console.log(`SESSION_SECRET=${sessionSecret}`);
console.log(`CREDENTIAL_ENCRYPTION_KEY=${encryptionKey}`);
