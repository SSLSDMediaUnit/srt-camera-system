import { createDatabase } from './connection.js';
import { runMigrations } from './migrate.js';

const dbPath = process.env.DATABASE_PATH ?? '../../data/srt-camera-system.db';
const handle = createDatabase(dbPath);
const applied = runMigrations(handle.sqlite);
handle.close();

console.log(
  applied.length > 0
    ? `Applied migrations: ${applied.join(', ')}`
    : 'Database already up to date.'
);
