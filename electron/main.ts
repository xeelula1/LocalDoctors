import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { app, BrowserWindow, dialog, Menu, nativeImage, Tray } from 'electron';

interface StartedServerHandle {
  port: number;
  close: () => Promise<void>;
}

interface StartServerModule {
  startServer: (overrides?: {
    port?: number;
    host?: string;
    dataDir?: string;
    dbPath?: string;
    frontendDistDir?: string;
  }) => Promise<StartedServerHandle>;
}

interface BackendProcessHandle {
  port: number;
  stop: () => Promise<void>;
}

let mainWindow: BrowserWindow | null = null;
let systemTray: Tray | null = null;
let backendHandle: BackendProcessHandle | null = null;
let isQuitting = false;
let shutdownPromise: Promise<void> | null = null;

app.setName('LocalDoctors');

function resolveAssetPath(fileName: string): string {
  const candidates = [
    path.resolve(__dirname, '..', '..', 'electron', 'assets', fileName),
    path.resolve(app.getAppPath(), 'electron', 'assets', fileName),
    path.resolve(process.resourcesPath ?? '', 'electron', 'assets', fileName),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return candidates[0];
}

function resolveBackendEntryPath(): string {
  const candidates = [
    path.resolve(__dirname, '..', 'index.js'),
    path.resolve(__dirname, '..', 'src', 'index.js'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return candidates[0];
}

function resolveFrontendDistDir(): string {
  return path.resolve(__dirname, '..', 'public');
}

function resolveNodeBinaryPath(): string {
  const binaryName = process.platform === 'win32' ? 'node.exe' : 'node';
  const resourcesDir = process.resourcesPath ?? '';
  const candidates = [
    path.join(resourcesDir, 'node', binaryName),
    path.join(resourcesDir, binaryName),
  ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return 'node';
}

export async function canLoadNodeSqlite(): Promise<boolean> {
  try {
    const sqliteModule = await import('node:sqlite');
    return typeof sqliteModule.DatabaseSync === 'function';
  } catch {
    return false;
  }
}

async function reserveEphemeralPort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('No se pudo asignar un puerto local efímero.')));
        return;
      }
      const { port } = address;
      server.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(port);
      });
    });
  });
}

function probeHealth(port: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port,
        path: '/api/health',
        timeout: 1500,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForHealth(port: number, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await probeHealth(port)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`El servidor local de LocalDoctors no respondió en 127.0.0.1:${port} tras ${timeoutMs}ms.`);
}

async function stopChildProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.killed) {
    return;
  }

  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Process already exited.
      }
      resolve();
    }, 4000);

    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });

    try {
      child.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function startEmbeddedBackend(userDataDir: string): Promise<BackendProcessHandle> {
  if (app.isPackaged) {
    process.env.NODE_ENV = 'production';
  }

  const entryPath = resolveBackendEntryPath();
  const frontendDistDir = resolveFrontendDistDir();

  if (await canLoadNodeSqlite()) {
    const mod = (await import(entryPath)) as StartServerModule;
    const started = await mod.startServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: userDataDir,
      frontendDistDir,
    });

    return {
      port: started.port,
      stop: async () => {
        await started.close();
      },
    };
  }

  const port = await reserveEphemeralPort();
  const nodeBin = resolveNodeBinaryPath();
  const child = spawn(nodeBin, [entryPath], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      HOST: '127.0.0.1',
      LOCALDOCTORS_DATA_DIR: userDataDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let stderrLog = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderrLog = `${stderrLog}${chunk.toString('utf8')}`.slice(-2000);
  });

  const earlyExitPromise = new Promise<never>((_, reject) => {
    child.once('error', (err) => {
      reject(new Error(`No se pudo iniciar Node local (${nodeBin}): ${err.message}`));
    });
    child.once('exit', (code) => {
      reject(new Error(`El backend local finalizó prematuramente (código ${code ?? 'desconocido'}). ${stderrLog}`));
    });
  });

  try {
    await Promise.race([waitForHealth(port, 10_000), earlyExitPromise]);
  } catch (err) {
    await stopChildProcess(child);
    throw err;
  }

  return {
    port,
    stop: async () => {
      await stopChildProcess(child);
    },
  };
}

export function createMainWindow(port: number): BrowserWindow {
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'LocalDoctors',
    icon: resolveAssetPath(iconFile),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const allowedOrigin = `http://127.0.0.1:${port}`;
  win.webContents.on('will-navigate', (event, navigationUrl) => {
    try {
      const parsed = new URL(navigationUrl);
      if (parsed.protocol === 'blob:' || parsed.origin === allowedOrigin) {
        return;
      }
    } catch {
      // Invalid URL - block navigation.
    }
    event.preventDefault();
  });

  win.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  win.webContents.session.setPermissionRequestHandler((_wc, _perm, callback) => {
    callback(false);
  });

  win.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      win.hide();
    }
  });

  void win.loadURL(`http://127.0.0.1:${port}`);
  return win;
}

function showAndFocusWindow(win: BrowserWindow): void {
  if (win.isDestroyed()) {
    return;
  }
  if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
}

export function createSystemTray(win: BrowserWindow, onQuit: () => Promise<void>): Tray {
  const rawIcon = nativeImage.createFromPath(resolveAssetPath('tray-icon.png'));
  const trayIcon =
    process.platform === 'win32' ? rawIcon.resize({ width: 16, height: 16 }) : rawIcon;

  const tray = new Tray(trayIcon);
  tray.setToolTip('LocalDoctors');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Abrir LocalDoctors',
      click: () => showAndFocusWindow(win),
    },
    {
      label: 'Ocultar',
      click: () => {
        if (!win.isDestroyed()) {
          win.hide();
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Cerrar completamente',
      click: () => {
        void onQuit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => showAndFocusWindow(win));
  tray.on('double-click', () => showAndFocusWindow(win));
  return tray;
}

async function shutdownApp(): Promise<void> {
  if (shutdownPromise) {
    return shutdownPromise;
  }

  isQuitting = true;
  shutdownPromise = (async () => {
    if (systemTray && !systemTray.isDestroyed()) {
      systemTray.destroy();
      systemTray = null;
    }

    if (backendHandle) {
      const handle = backendHandle;
      backendHandle = null;
      try {
        await handle.stop();
      } catch (err) {
        console.error('Error cerrando el servidor local de LocalDoctors:', err);
      }
    }

    app.quit();
  })();

  return shutdownPromise;
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      showAndFocusWindow(mainWindow);
    }
  });

  app.on('window-all-closed', () => {
    if (isQuitting) {
      app.quit();
    }
  });

  app.on('before-quit', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      void shutdownApp();
    }
  });

  void app.whenReady().then(async () => {
    try {
      const userDataDir = app.getPath('userData');
      backendHandle = await startEmbeddedBackend(userDataDir);
      mainWindow = createMainWindow(backendHandle.port);
      systemTray = createSystemTray(mainWindow, shutdownApp);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      dialog.showErrorBox('Error al iniciar LocalDoctors', message);
      await shutdownApp();
    }
  });
}
