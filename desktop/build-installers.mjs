import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgPath = path.join(__dirname, 'package.json');
const cfgPath = path.join(__dirname, 'config.json');

const originalPkgRaw = fs.readFileSync(pkgPath, 'utf8');
const originalCfgRaw = fs.readFileSync(cfgPath, 'utf8');

const serverUrlArg = process.argv
  .find((arg) => arg.startsWith('--server='))
  ?.slice('--server='.length)
  ?.trim();

const baseCfg = JSON.parse(originalCfgRaw);
const targetServerUrl = serverUrlArg || baseCfg.defaultServerUrl || 'https://resto.dominal.in';

function runBuilder(args) {
  execSync(`npx electron-builder ${args}`, {
    cwd: __dirname,
    stdio: 'inherit',
    env: {
      ...process.env,
      CSC_IDENTITY_AUTO_DISCOVERY: 'false',
    },
  });
}

try {
  console.log(`\n==> Packaging Dominal Installers for server: ${targetServerUrl}\n`);

  const posAppDir = path.join(__dirname, 'pos-app');
  if (fs.existsSync(path.join(posAppDir, 'package.json'))) {
    console.log('==> [0/2] Building Local Chowpati POS bundle (desktop/pos-dist)...');
    execSync('npm run build', {
      cwd: posAppDir,
      stdio: 'inherit',
    });
  }

  // 1. Build Client POS Installer + Portable (.exe)
  const clientPkg = JSON.parse(originalPkgRaw);
  clientPkg.name = 'dominal-cloud-pos';
  clientPkg.productName = 'Dominal Cloud POS';
  clientPkg.build.appId = 'com.dominal.cloudpos';
  clientPkg.build.productName = 'Dominal Cloud POS';
  clientPkg.build.win.icon = 'assets/icon.ico';
  clientPkg.build.nsis.shortcutName = 'Dominal Cloud POS';
  clientPkg.build.nsis.artifactName = 'Dominal-POS-Setup-${version}.exe';
  clientPkg.build.portable.artifactName = 'Dominal-POS-Portable-${version}.exe';
  fs.writeFileSync(pkgPath, `${JSON.stringify(clientPkg, null, 2)}\n`, 'utf8');
  fs.writeFileSync(
    cfgPath,
    `${JSON.stringify({ defaultServerUrl: targetServerUrl, appFlavor: 'client' }, null, 2)}\n`,
    'utf8'
  );

  console.log('==> [1/2] Building Client POS Setup + Portable (.exe)...');
  runBuilder('--win nsis portable');

  // 2. Build Developer Admin Installer (.exe)
  const adminPkg = JSON.parse(originalPkgRaw);
  adminPkg.name = 'dominal-saas-admin';
  adminPkg.productName = 'Dominal SaaS Admin';
  adminPkg.build.appId = 'com.dominal.posadmin';
  adminPkg.build.productName = 'Dominal SaaS Admin';
  adminPkg.build.win.icon = 'assets/admin-icon.ico';
  adminPkg.build.win.target = [{ target: 'nsis', arch: ['x64'] }];
  adminPkg.build.nsis.shortcutName = 'Dominal SaaS Admin';
  adminPkg.build.nsis.artifactName = 'Dominal-Admin-Setup-${version}.exe';
  delete adminPkg.build.portable;
  adminPkg.build.files = (adminPkg.build.files || []).filter((f) => f !== 'pos-dist/**/*');
  fs.writeFileSync(pkgPath, `${JSON.stringify(adminPkg, null, 2)}\n`, 'utf8');
  fs.writeFileSync(
    cfgPath,
    `${JSON.stringify({ defaultServerUrl: targetServerUrl, appFlavor: 'admin' }, null, 2)}\n`,
    'utf8'
  );

  console.log('\n==> [2/2] Building Developer Admin Setup (.exe)...');
  runBuilder('--win nsis');

  const releaseDir = path.resolve(__dirname, '..', 'release');
  const distDir = path.join(__dirname, 'dist');
  fs.mkdirSync(releaseDir, { recursive: true });
  for (const name of [
    `Dominal-Admin-Setup-${clientPkg.version}.exe`,
    `Dominal-POS-Setup-${clientPkg.version}.exe`,
    `Dominal-POS-Portable-${clientPkg.version}.exe`,
  ]) {
    const src = path.join(distDir, name);
    const dst = path.join(releaseDir, name);
    if (fs.existsSync(src)) {
      try {
        fs.copyFileSync(src, dst);
      } catch (copyErr) {
        console.warn(`[warn] Could not overwrite ${dst} (file in use?): ${copyErr.message}. Fresh build stays in ${src}`);
      }
    }
  }

  console.log('\n==> All Dominal Windows installers built in desktop/dist/ and copied to release/!\n');
} finally {
  fs.writeFileSync(pkgPath, originalPkgRaw, 'utf8');
  fs.writeFileSync(cfgPath, `${JSON.stringify({ defaultServerUrl: targetServerUrl, appFlavor: 'client' }, null, 2)}\n`, 'utf8');
}
