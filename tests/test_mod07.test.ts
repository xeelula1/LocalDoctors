import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = process.cwd();

describe('MOD-07 — Empaquetado Electron Windows y Portable ChromeOS', () => {
  it('genera iconos PNG e ICO válidos en electron/assets/', () => {
    const iconPngPath = path.join(ROOT_DIR, 'electron', 'assets', 'icon.png');
    const trayPngPath = path.join(ROOT_DIR, 'electron', 'assets', 'tray-icon.png');
    const iconIcoPath = path.join(ROOT_DIR, 'electron', 'assets', 'icon.ico');

    for (const pngPath of [iconPngPath, trayPngPath]) {
      expect(fs.existsSync(pngPath)).toBe(true);
      const buf = fs.readFileSync(pngPath);
      expect(buf.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR');
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      expect(width).toBeGreaterThanOrEqual(16);
      expect(height).toBeGreaterThanOrEqual(16);
    }

    expect(fs.existsSync(iconIcoPath)).toBe(true);
    const ico = fs.readFileSync(iconIcoPath);
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(3);
  });

  it('compila backend, frontend SPA y Electron main/preload sin faltantes', () => {
    const requiredFiles = [
      path.join(ROOT_DIR, 'dist', 'index.js'),
      path.join(ROOT_DIR, 'dist', 'public', 'index.html'),
      path.join(ROOT_DIR, 'dist', 'electron', 'main.js'),
      path.join(ROOT_DIR, 'dist', 'electron', 'preload.js'),
    ];

    for (const filePath of requiredFiles) {
      expect(fs.existsSync(filePath)).toBe(true);
    }

    const mainTs = fs.readFileSync(path.join(ROOT_DIR, 'electron', 'main.ts'), 'utf8');
    expect(mainTs).toContain("app.setName('LocalDoctors')");
    expect(mainTs).toContain('requestSingleInstanceLock');
    expect(mainTs).toContain('canLoadNodeSqlite');
    expect(mainTs).toContain('127.0.0.1');
    expect(mainTs).toContain('Abrir LocalDoctors');
    expect(mainTs).toContain('Ocultar');
    expect(mainTs).toContain('Cerrar completamente');
    expect(mainTs).toContain('contextIsolation: true');
    expect(mainTs).toContain('nodeIntegration: false');

    const preloadTs = fs.readFileSync(path.join(ROOT_DIR, 'electron', 'preload.ts'), 'utf8');
    expect(preloadTs).toContain('localDoctorsDesktop');
    expect(preloadTs).toContain('contextBridge.exposeInMainWorld');
  });

  it('declara scripts oficiales y bloque NSIS de electron-builder en package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));

    expect(pkg.main).toBe('dist/electron/main.js');
    expect(pkg.scripts.build).toContain('build:backend');
    expect(pkg.scripts.build).toContain('build:frontend');
    expect(pkg.scripts.build).toContain('build:electron');
    expect(pkg.scripts['package:win']).toContain('electron-builder');
    expect(pkg.scripts['package:chromeos']).toContain('package-chromeos.mjs');

    expect(pkg.build.appId).toBe('com.localdoctors.app');
    expect(pkg.build.productName).toBe('LocalDoctors');
    expect(pkg.build.directories.output).toBe('release');
    expect(pkg.build.win.icon).toBe('electron/assets/icon.ico');
    expect(pkg.build.nsis.oneClick).toBe(false);
    expect(pkg.build.nsis.allowToChangeInstallationDirectory).toBe(true);
    expect(pkg.build.nsis.shortcutName).toBe('LocalDoctors');
  });

  it('incluye lanzador Crostini y genera el paquete portable ChromeOS (.zip y directorio)', () => {
    const shSource = fs.readFileSync(
      path.join(ROOT_DIR, 'portable-chromeos', 'iniciar-localdoctors.sh'),
      'utf8'
    );
    expect(shSource).toContain('LOCALDOCTORS_DATA_DIR');
    expect(shSource).toContain('127.0.0.1');
    expect(shSource).toContain('/api/health');
    expect(shSource).toContain('--app=');
    expect(shSource).toContain('xdg-open');

    const desktopSource = fs.readFileSync(
      path.join(ROOT_DIR, 'portable-chromeos', 'localdoctors.desktop'),
      'utf8'
    );
    expect(desktopSource).toContain('[Desktop Entry]');
    expect(desktopSource).toContain('Name=LocalDoctors');
    expect(desktopSource).toContain('iniciar-localdoctors.sh');

    execFileSync(process.execPath, [path.join(ROOT_DIR, 'portable-chromeos', 'package-chromeos.mjs')], {
      cwd: ROOT_DIR,
      stdio: 'pipe',
    });

    const portableDir = path.join(ROOT_DIR, 'release', 'LocalDoctors-ChromeOS-portable');
    const zipPath = path.join(ROOT_DIR, 'release', 'LocalDoctors-ChromeOS-portable.zip');

    expect(fs.existsSync(path.join(portableDir, 'dist', 'index.js'))).toBe(true);
    expect(fs.existsSync(path.join(portableDir, 'dist', 'public', 'index.html'))).toBe(true);
    expect(fs.existsSync(path.join(portableDir, 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(portableDir, 'node_modules', 'express', 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(portableDir, 'localdoctors.desktop'))).toBe(true);

    const copiedSh = fs.readFileSync(path.join(portableDir, 'iniciar-localdoctors.sh'), 'utf8');
    expect(copiedSh.includes('\r\n')).toBe(false);

    expect(fs.existsSync(zipPath)).toBe(true);
    const zipHeader = fs.readFileSync(zipPath).subarray(0, 4);
    expect(zipHeader).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    expect(fs.statSync(zipPath).size).toBeGreaterThan(10_000);
  });
});
