import { createDatabase } from './connection.js';
import { runMigrations } from './migrate.js';
import { seedBuiltInData } from './seed.js';

const dbPath = process.env.DATABASE_PATH ?? '../../data/srt-camera-system.db';
const handle = createDatabase(dbPath);
runMigrations(handle.sqlite);
seedBuiltInData(handle.db);
handle.close();

console.log('Seeded built-in event profiles and default settings.');
