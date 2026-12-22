import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import * as schema from './schema/index.js';

export type DrizzleDB = BetterSQLite3Database<typeof schema>;

export interface DatabaseHandle {
  sqlite: Database.Database;
  db: DrizzleDB;
  filePath: string;
  close: () => void;
}

export function createDatabase(filePath: string): DatabaseHandle {
  const resolved = filePath === ':memory:' ? ':memory:' : path.resolve(filePath);
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  const sqlite = new Database(resolved);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('synchronous = NORMAL');

  const db = drizzle(sqlite, { schema });

  return {
    sqlite,
    db,
    filePath: resolved,
    close: () => {
      try {
        sqlite.close();
      } catch {
        // already closed
      }
    }
  };
}
