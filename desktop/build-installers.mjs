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
  fs.writeFileSync(pkgPath, `${JSON.stringify(adminPkg, null, 2)}\n`, 'utf8');
  fs.writeFileSync(
    cfgPath,
    `${JSON.stringify({ defaultServerUrl: targetServerUrl, appFlavor: 'admin' }, null, 2)}\n`,
    'utf8'
  );

  console.log('\n==> [2/2] Building Developer Admin Setup (.exe)...');
  runBuilder('--win nsis');

  console.log('\n==> All Dominal Windows installers built cleanly in desktop/dist/!\n');
} finally {
  fs.writeFileSync(pkgPath, originalPkgRaw, 'utf8');
  fs.writeFileSync(cfgPath, `${JSON.stringify({ defaultServerUrl: targetServerUrl, appFlavor: 'client' }, null, 2)}\n`, 'utf8');
}
