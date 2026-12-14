import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yazl from 'yazl';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const RELEASE_DIR = path.join(ROOT_DIR, 'release');
const PORTABLE_NAME = 'LocalDoctors-ChromeOS-portable';
const PORTABLE_DIR = path.join(RELEASE_DIR, PORTABLE_NAME);
const ZIP_PATH = path.join(RELEASE_DIR, `${PORTABLE_NAME}.zip`);

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function assertExists(targetPath, label) {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Falta ${label} en ${targetPath}. Ejecuta "npm run build" antes de empaquetar.`);
  }
}

function copyRecursive(src, dest, options = {}) {
  const { normalizeLf = false, skipDirs = new Set() } = options;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    const dirName = path.basename(src);
    if (skipDirs.has(dirName)) {
      return;
    }
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry), options);
    }
    return;
  }

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (normalizeLf) {
    const text = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
    fs.writeFileSync(dest, text, 'utf8');
  } else {
    fs.copyFileSync(src, dest);
  }
}

function resolvePackageDir(pkgName, fromDir) {
  let currentDir = fromDir;
  while (true) {
    const candidate = path.join(currentDir, 'node_modules', pkgName);
    if (fs.existsSync(path.join(candidate, 'package.json'))) {
      return candidate;
    }
    const parent = path.dirname(currentDir);
    if (parent === currentDir) {
      break;
    }
    currentDir = parent;
  }
  return null;
}

function copyProductionDependencies(rootPkg, rootDir, targetDir) {
  const visited = new Set();
  const queue = Object.keys(rootPkg.dependencies ?? {}).map((name) => ({
    name,
    fromDir: rootDir,
  }));

  while (queue.length > 0) {
    const item = queue.shift();
    if (!item) {
      continue;
    }
    const pkgDir = resolvePackageDir(item.name, item.fromDir);
    if (!pkgDir) {
      continue;
    }

    const realPkgDir = fs.realpathSync(pkgDir);
    if (visited.has(realPkgDir)) {
      continue;
    }
    visited.add(realPkgDir);

    const destPkgDir = path.join(targetDir, 'node_modules', item.name);
    if (!fs.existsSync(destPkgDir)) {
      copyRecursive(realPkgDir, destPkgDir, { skipDirs: new Set(['.bin']) });
    }

    const pkgJson = readJson(path.join(realPkgDir, 'package.json'));
    const nextDeps = {
      ...(pkgJson.dependencies ?? {}),
      ...(pkgJson.optionalDependencies ?? {}),
    };
    for (const depName of Object.keys(nextDeps)) {
      queue.push({ name: depName, fromDir: realPkgDir });
    }
  }
}

async function createZipFromDirectory(sourceDir, zipOutPath, rootPrefix) {
  const zip = new yazl.ZipFile();

  function addDirectory(currentDir) {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(sourceDir, fullPath).split(path.sep).join('/');
      const zipPath = `${rootPrefix}/${relPath}`;

      if (entry.isDirectory()) {
        addDirectory(fullPath);
      } else {
        const isShellScript = entry.name.endsWith('.sh');
        zip.addFile(fullPath, zipPath, isShellScript ? { mode: 0o100755 } : undefined);
      }
    }
  }

  addDirectory(sourceDir);

  await new Promise((resolve, reject) => {
    const outStream = fs.createWriteStream(zipOutPath);
    outStream.on('close', resolve);
    outStream.on('error', reject);
    zip.outputStream.on('error', reject);
    zip.outputStream.pipe(outStream);
    zip.end();
  });
}

async function main() {
  const distDir = path.join(ROOT_DIR, 'dist');
  const distIndex = path.join(distDir, 'index.js');
  const distPublicIndex = path.join(distDir, 'public', 'index.html');
  const rootPkgPath = path.join(ROOT_DIR, 'package.json');

  assertExists(distIndex, 'backend compilado (dist/index.js)');
  assertExists(distPublicIndex, 'frontend compilado (dist/public/index.html)');
  assertExists(rootPkgPath, 'package.json');

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  fs.rmSync(PORTABLE_DIR, { recursive: true, force: true });
  fs.rmSync(ZIP_PATH, { force: true });
  fs.mkdirSync(PORTABLE_DIR, { recursive: true });

  // 1. Copy compiled backend & frontend (exclude Electron bundle files from ChromeOS package)
  copyRecursive(distDir, path.join(PORTABLE_DIR, 'dist'), {
    skipDirs: new Set(['electron']),
  });

  // 2. Copy runtime package.json & production node_modules
  const rootPkg = readJson(rootPkgPath);
  const portablePkg = {
    name: rootPkg.name,
    version: rootPkg.version,
    description: rootPkg.description,
    main: 'dist/index.js',
    scripts: {
      start: 'node dist/index.js',
    },
    dependencies: rootPkg.dependencies,
    engines: {
      node: '>=22.13.0',
    },
  };
  fs.writeFileSync(
    path.join(PORTABLE_DIR, 'package.json'),
    `${JSON.stringify(portablePkg, null, 2)}\n`,
    'utf8'
  );
  copyProductionDependencies(rootPkg, ROOT_DIR, PORTABLE_DIR);

  // 3. Copy ChromeOS launcher scripts & icon
  copyRecursive(
    path.join(__dirname, 'iniciar-localdoctors.sh'),
    path.join(PORTABLE_DIR, 'iniciar-localdoctors.sh'),
    { normalizeLf: true }
  );
  try {
    fs.chmodSync(path.join(PORTABLE_DIR, 'iniciar-localdoctors.sh'), 0o755);
  } catch {
    // Windows ignores POSIX execute bit; zip preserves 0o100755.
  }

  copyRecursive(
    path.join(__dirname, 'localdoctors.desktop'),
    path.join(PORTABLE_DIR, 'localdoctors.desktop'),
    { normalizeLf: true }
  );

  const iconPngPath = path.join(ROOT_DIR, 'electron', 'assets', 'icon.png');
  if (fs.existsSync(iconPngPath)) {
    fs.copyFileSync(iconPngPath, path.join(PORTABLE_DIR, 'icon.png'));
  }

  // 4. Bundle ZIP
  await createZipFromDirectory(PORTABLE_DIR, ZIP_PATH, PORTABLE_NAME);

  console.log(`Paquete portable ChromeOS creado en:\n- ${PORTABLE_DIR}\n- ${ZIP_PATH}`);
}

main().catch((err) => {
  console.error('Error empaquetando LocalDoctors ChromeOS:', err);
  process.exit(1);
});
