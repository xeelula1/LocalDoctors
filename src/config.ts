import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface AppConfig {
  port: number;
  host: string;
  nodeEnv: string;
  dataDir: string;
  storageDir: string;
  tmpDir: string;
  dbPath: string;
  legacyDbPath: string | null;
  jwtSecret: string;
  jwtExpiresIn: string;
  maxFileSizeBytes: number;
  backupMaxZipBytes: number;
  maxRecentSessions: number;
  reminderWindowHours: number;
}

export const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024;
export const BACKUP_MAX_ZIP_BYTES = 500 * 1024 * 1024;
const MAX_RECENT_SESSIONS = 3;
const REMINDER_WINDOW_HOURS = 24;
const SECRET_FILE_NAME = '.jwt_secret';

/**
 * Resolves the local application data directory based on environment overrides and OS conventions.
 */
export function resolveDefaultDataDir(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): string {
  const configuredDir = env.LOCALDOCTORS_DATA_DIR?.trim();
  if (configuredDir) {
    return path.resolve(configuredDir);
  }

  if (platform === 'win32') {
    const appData = env.APPDATA?.trim() || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'LocalDoctors');
  }

  const xdgDataHome = env.XDG_DATA_HOME?.trim() || path.join(os.homedir(), '.local', 'share');
  return path.join(xdgDataHome, 'LocalDoctors');
}

/**
 * Loads JWT_SECRET from environment or persists a 64-byte hex secret under `<dataDir>/.jwt_secret`.
 */
export function loadOrCreateJwtSecret(
  dataDir: string,
  envSecret?: string,
  _nodeEnv: string = process.env.NODE_ENV || 'development'
): string {
  const trimmedEnv = envSecret?.trim();
  if (trimmedEnv) {
    if (trimmedEnv.length < 32) {
      throw new Error('JWT_SECRET must be at least 32 characters long when provided');
    }
    return trimmedEnv;
  }

  const secretPath = path.join(dataDir, SECRET_FILE_NAME);
  if (fs.existsSync(secretPath)) {
    const stored = fs.readFileSync(secretPath, 'utf8').trim();
    if (stored.length >= 32) {
      return stored;
    }
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const generated = crypto.randomBytes(64).toString('hex');
  fs.writeFileSync(secretPath, generated, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(secretPath, 0o600);
  } catch {
    // Windows ACLs may ignore POSIX mode bits; file creation remains scoped to user profile.
  }
  return generated;
}

/**
 * Builds the runtime application configuration with optional overrides for tests or Electron.
 */
export function getConfig(
  overrides?: Partial<Pick<AppConfig, 'port' | 'host' | 'dataDir' | 'dbPath'>>
): AppConfig {
  const nodeEnv = process.env.NODE_ENV?.trim() || 'development';
  const parsedPort = Number.parseInt(process.env.PORT || '3001', 10);
  const port =
    overrides?.port !== undefined
      ? overrides.port
      : Number.isInteger(parsedPort) && parsedPort >= 0
        ? parsedPort
        : 3001;
  const host = overrides?.host?.trim() || process.env.HOST?.trim() || '127.0.0.1';
  const dataDir = overrides?.dataDir
    ? path.resolve(overrides.dataDir)
    : resolveDefaultDataDir();
  const storageDir = path.join(dataDir, 'storage');
  const tmpDir = path.join(dataDir, 'tmp');

  const envDbPath = process.env.DB_PATH?.trim();
  const dbPath =
    overrides?.dbPath !== undefined
      ? overrides.dbPath
      : envDbPath
        ? envDbPath === ':memory:'
          ? ':memory:'
          : path.resolve(envDbPath)
        : path.join(dataDir, 'healthtrack.db');

  let legacyDbPath: string | null = null;
  const envLegacyPath = process.env.LEGACY_DB_PATH?.trim();
  if (envLegacyPath) {
    legacyDbPath = path.resolve(envLegacyPath);
  } else if (nodeEnv !== 'test') {
    const cwdLegacy = path.resolve(process.cwd(), 'healthtrack.db');
    if (fs.existsSync(cwdLegacy)) {
      legacyDbPath = cwdLegacy;
    }
  }

  const jwtSecret = loadOrCreateJwtSecret(dataDir, process.env.JWT_SECRET, nodeEnv);
  const jwtExpiresIn = process.env.JWT_EXPIRES_IN?.trim() || '24h';

  return {
    port,
    host,
    nodeEnv,
    dataDir,
    storageDir,
    tmpDir,
    dbPath,
    legacyDbPath,
    jwtSecret,
    jwtExpiresIn,
    maxFileSizeBytes: MAX_FILE_SIZE_BYTES,
    backupMaxZipBytes: BACKUP_MAX_ZIP_BYTES,
    maxRecentSessions: MAX_RECENT_SESSIONS,
    reminderWindowHours: REMINDER_WINDOW_HOURS,
  };
}
