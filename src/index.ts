import type http from 'node:http';
import { createApp } from './app';
import { getConfig } from './config';
import { closeDatabase, initDatabase } from './database/connection';

export interface StartedServer {
  server: http.Server;
  port: number;
  host: string;
  close: () => Promise<void>;
}

/**
 * Initializes SQLite, builds the Express app, and binds the HTTP server locally.
 */
export async function startServer(
  overrides?: Partial<{
    port: number;
    host: string;
    dataDir: string;
    dbPath: string;
    frontendDistDir: string;
  }>
): Promise<StartedServer> {
  const config = getConfig({
    port: overrides?.port,
    host: overrides?.host,
    dataDir: overrides?.dataDir,
    dbPath: overrides?.dbPath,
  });

  const db = initDatabase(config.dbPath, config.legacyDbPath);
  const app = createApp({
    db,
    storageDir: config.storageDir,
    frontendDistDir: overrides?.frontendDistDir,
  });

  const server = await new Promise<http.Server>((resolve, reject) => {
    const httpServer = app.listen(config.port, config.host, () => resolve(httpServer));
    httpServer.once('error', reject);
  });

  const address = server.address();
  const boundPort = typeof address === 'object' && address !== null ? address.port : config.port;
  let closed = false;

  const close = async (): Promise<void> => {
    if (closed) {
      return;
    }
    closed = true;

    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
    });

    closeDatabase();
  };

  return {
    server,
    port: boundPort,
    host: config.host,
    close,
  };
}

if (require.main === module) {
  startServer()
    .then((started) => {
      console.log(`LocalDoctors API escuchando en http://${started.host}:${started.port}`);

      const shutdown = async (): Promise<void> => {
        try {
          await started.close();
          process.exit(0);
        } catch (err) {
          console.error('Error al cerrar LocalDoctors:', err);
          process.exit(1);
        }
      };

      process.once('SIGINT', () => {
        void shutdown();
      });
      process.once('SIGTERM', () => {
        void shutdown();
      });
    })
    .catch((err) => {
      console.error('Error al iniciar LocalDoctors:', err);
      closeDatabase();
      process.exit(1);
    });
}
