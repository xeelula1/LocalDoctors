import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DatabaseSync, DatabaseSyncOptions } from 'node:sqlite';
import { getConfig } from '../config';
import { runMigrations } from './migrations';

interface NodeSqliteModule {
  DatabaseSync: new (location: string, options?: DatabaseSyncOptions) => DatabaseSync;
}

const runtimeRequire = createRequire(path.join(process.cwd(), 'package.json'));

function createSqliteDatabase(location: string, options?: DatabaseSyncOptions): DatabaseSync {
  const { DatabaseSync: SqliteDatabaseSync } = runtimeRequire('node:sqlite') as NodeSqliteModule;
  return options ? new SqliteDatabaseSync(location, options) : new SqliteDatabaseSync(location);
}

let db: DatabaseSync | null = null;

/**
 * Initializes the SQLite connection (non-destructively copying any legacy DB if needed),
 * applies WAL/FK/busy_timeout PRAGMAs, and executes idempotent schema migrations.
 */
export function initDatabase(dbPath?: string, legacyDbPath?: string | null): DatabaseSync {
  if (db) {
    db.close();
    db = null;
  }

  const resolvedConfig = dbPath === undefined || legacyDbPath === undefined ? getConfig() : null;
  const targetDbPath = dbPath ?? resolvedConfig!.dbPath;
  const sourceLegacyPath = legacyDbPath !== undefined ? legacyDbPath : resolvedConfig!.legacyDbPath;

  if (targetDbPath !== ':memory:') {
    const resolvedTarget = path.resolve(targetDbPath);
    fs.mkdirSync(path.dirname(resolvedTarget), { recursive: true });

    if (!fs.existsSync(resolvedTarget) && sourceLegacyPath) {
      const resolvedSource = path.resolve(sourceLegacyPath);
      if (resolvedSource !== resolvedTarget && fs.existsSync(resolvedSource)) {
        fs.copyFileSync(resolvedSource, resolvedTarget);
      }
    }
  }

  const database = createSqliteDatabase(targetDbPath);
  database.exec(
    'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;'
  );
  runMigrations(database, targetDbPath);

  db = database;
  return database;
}

/**
 * Returns the active SQLite DatabaseSync instance, initializing it lazily if needed.
 */
export function getDatabase(): DatabaseSync {
  if (!db) {
    return initDatabase();
  }
  return db;
}

/**
 * Closes the active SQLite connection and resets the singleton reference.
 */
export function closeDatabase(): void {
  if (db) {
    db.close();
    db = null;
  }
}
