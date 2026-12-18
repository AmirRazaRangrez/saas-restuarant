const { app, BrowserWindow, dialog, ipcMain, Menu, session } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CLIENT_PARTITION = 'persist:petpooja-pos';
const ADMIN_PARTITION = 'persist:dominal-admin';
const CONFIG_FILE_NAME = 'device-config.json';
const DEVICE_ID_FILE_NAME = 'device-id.txt';
const CLOCK_ROLLBACK_GRACE_MS = 120 * 1000;

let mainWindow = null;
let expiryWatchTimer = null;
let clockOffsetMs = 0;
let lastLockContext = {
  reason: 'expired_6am',
  message: 'Subscription window closed at 6:00 AM.',
  online: false,
};

function getOrCreateDeviceId() {
  const file = path.join(app.getPath('userData'), DEVICE_ID_FILE_NAME);
  try {
    if (fs.existsSync(file)) {
      const existing = fs.readFileSync(file, 'utf8').trim();
      if (existing.length >= 8) return existing;
    }
    const created = `WIN-${crypto.randomUUID().toUpperCase()}`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, created, 'utf8');
    return created;
  } catch {
    return `WIN-${crypto.randomUUID().toUpperCase()}`;
  }
}

function readBundleDefaults() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8');
    const parsed = JSON.parse(raw);
    return {
      defaultServerUrl: parsed.defaultServerUrl || 'https://resto.dominal.in',
      appFlavor: parsed.appFlavor === 'admin' ? 'admin' : 'client',
    };
  } catch {
    return { defaultServerUrl: 'https://resto.dominal.in', appFlavor: 'client' };
  }
}

function isAdminApp() {
  return readBundleDefaults().appFlavor === 'admin';
}

function readLicensingPublic() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'licensing-public.json'), 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function compute6AmExpiryAfterDays(days, nowMs = Date.now()) {
  const istOffsetMs = 330 * 60 * 1000;
  const futureIst = new Date(nowMs + istOffsetMs + days * 24 * 60 * 60 * 1000);
  const y = futureIst.getUTCFullYear();
  const m = String(futureIst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(futureIst.getUTCDate()).padStart(2, '0');
  return new Date(`${y}-${m}-${d}T06:00:00+05:30`).toISOString();
}

function getHmacKey(deviceId) {
  const lic = readLicensingPublic();
  const seed = [
    deviceId || getOrCreateDeviceId(),
    os.hostname(),
    lic?.publicKeySpkiBase64 || 'dominal-default-pub',
    'dominal-guard-v1',
  ].join('|');
  return crypto.createHash('sha256').update(seed).digest();
}

function computeConfigHmac(cfg) {
  const clone = { ...cfg };
  delete clone.integrityHmac;
  const sortedKeys = Object.keys(clone).sort();
  const canonical = JSON.stringify(clone, sortedKeys);
  return crypto.createHmac('sha256', getHmacKey(cfg.deviceId)).update(canonical).digest('hex');
}

function verifyConfigIntegrity(cfg) {
  if (!cfg || typeof cfg !== 'object') return false;
  if (!cfg.integrityHmac) return 'legacy';
  try {
    const expected = computeConfigHmac(cfg);
    const a = Buffer.from(String(cfg.integrityHmac), 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function getDeviceConfigPath() {
  return path.join(app.getPath('userData'), CONFIG_FILE_NAME);
}

function readDeviceConfig() {
  try {
    const file = getDeviceConfigPath();
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || !parsed.serverUrl || !parsed.restaurantCode) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeDeviceConfig(data) {
  const file = getDeviceConfigPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const stamped = {
    ...data,
    lastSeenUtcMs: Math.max(Number(data.lastSeenUtcMs || 0), Date.now()),
  };
  stamped.integrityHmac = computeConfigHmac(stamped);
  fs.writeFileSync(file, JSON.stringify(stamped, null, 2), 'utf8');
  return stamped;
}

function clearDeviceConfig() {
  try {
    const file = getDeviceConfigPath();
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // ignore unlink failures
  }
}

function normalizeServerUrl(url) {
  const trimmed = String(url || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('Server URL must start with http:// or https://');
  }
  return trimmed;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function checkServerReachable(serverUrl) {
  if (!serverUrl) return false;
  try {
    const res = await fetchWithTimeout(`${serverUrl}/login`, { method: 'HEAD' }, 3500);
    return res.status < 500;
  } catch {
    return false;
  }
}

function timingSafeHexEqual(hexA, hexB) {
  const a = Buffer.from(String(hexA || ''), 'hex');
  const b = Buffer.from(String(hexB || ''), 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyOfflineUnlockInput(rawInput, cfg) {
  const input = String(rawInput || '').trim();
  const lic = readLicensingPublic();
  if (!lic) {
    throw new Error('Licensing configuration missing in application bundle.');
  }
  if (!input) {
    throw new Error('Please enter a Dominal Unlock Code or Master Password.');
  }

  // Option A: Ed25519 Signed Per-Restaurant / Per-Device Code (DOM1.<payload>.<sig>)
  if (input.toUpperCase().startsWith('DOM1.')) {
    const parts = input.split('.');
    if (parts.length !== 3) {
      throw new Error('Malformed DOM1 unlock code format.');
    }
    const [, payloadB64, sigB64] = parts;
    const pubKey = crypto.createPublicKey({
      key: Buffer.from(lic.publicKeySpkiBase64, 'base64'),
      format: 'der',
      type: 'spki',
    });
    const sigOk = crypto.verify(
      null,
      Buffer.from(payloadB64, 'utf8'),
      pubKey,
      Buffer.from(sigB64, 'base64url')
    );
    if (!sigOk) {
      throw new Error('Invalid Dominal unlock code signature.');
    }

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload || payload.v !== 1 || !payload.c || !payload.e) {
      throw new Error('Invalid unlock code payload.');
    }
    if (String(payload.c).toUpperCase() !== String(cfg.restaurantCode).toUpperCase()) {
      throw new Error(`This unlock code is for restaurant ${payload.c}, not ${cfg.restaurantCode}.`);
    }
    if (payload.d && payload.d !== '*' && payload.d !== cfg.deviceId) {
      throw new Error('This unlock code is locked to a different Device ID.');
    }
    if (Number(payload.e) <= Date.now()) {
      throw new Error('This unlock code has already passed its 6:00 AM expiry.');
    }

    return {
      kind: 'token',
      token: input,
      planExpiresAt: new Date(Number(payload.e)).toISOString(),
    };
  }

  // Option B: Developer Master Password (salted SHA-256)
  const digest = crypto
    .createHash('sha256')
    .update(`${lic.masterSalt}${input}`, 'utf8')
    .digest('hex');
  if (!timingSafeHexEqual(digest, lic.masterHashSha256)) {
    throw new Error('Invalid Dominal Unlock Code or Developer Master Password.');
  }

  return {
    kind: 'master',
    masterKey: input,
    planExpiresAt: compute6AmExpiryAfterDays(30, Date.now()),
  };
}

function evaluateLocalLicense(cfg, serverNowMs = null) {
  const integrity = verifyConfigIntegrity(cfg);
  if (integrity === false) {
    return {
      locked: true,
      reason: 'offline_unverified',
      message: 'Offline license cache failed tamper verification. Re-verify online or enter Admin code.',
    };
  }

  if (cfg.suspendedLocally) {
    return {
      locked: true,
      reason: 'suspended',
      message: 'This restaurant service is paused by Dominal Technology (dominal.in).',
    };
  }

  const rawNow = Date.now();
  if (!serverNowMs && cfg.lastSeenUtcMs && rawNow < cfg.lastSeenUtcMs - CLOCK_ROLLBACK_GRACE_MS) {
    return {
      locked: true,
      reason: 'clock_tamper',
      message: 'Device clock rollback detected while offline. Connect internet or enter Dominal Admin unlock.',
    };
  }

  if (!cfg.planExpiresAt) {
    if (!serverNowMs) {
      return {
        locked: true,
        reason: 'offline_unverified',
        message: 'Initial subscription expiry date has not been synced with Dominal Cloud yet.',
      };
    }
    return { locked: false };
  }

  const expMs = Date.parse(cfg.planExpiresAt);
  const effectiveNowMs = serverNowMs || rawNow + clockOffsetMs;
  if (Number.isNaN(expMs) || effectiveNowMs >= expMs) {
    return {
      locked: true,
      reason: 'expired_6am',
      message:
        'Subscription ended at 6:00 AM cutoff. Call Dominal Technology (dominal.in) and enter Admin Unlock Code.',
    };
  }

  return { locked: false };
}

async function showExpiredLockScreen(win, cfg, lockInfo, online = false) {
  if (!win) return;
  lastLockContext = {
    reason: lockInfo.reason || 'expired_6am',
    message: lockInfo.message || 'Subscription window closed at 6:00 AM.',
    restaurantName: cfg?.restaurantName || 'Dominal POS Terminal',
    restaurantCode: cfg?.restaurantCode || '—',
    planExpiresAt: cfg?.planExpiresAt || null,
    deviceId: cfg?.deviceId || getOrCreateDeviceId(),
    serverUrl: cfg?.serverUrl || readBundleDefaults().defaultServerUrl,
    online: Boolean(online),
  };
  win.setTitle(`${lastLockContext.restaurantName} · Dominal Subscription Lock`);
  await win.loadFile(path.join(__dirname, 'expired.html'));
}

function stopExpiryWatcher() {
  if (expiryWatchTimer) {
    clearInterval(expiryWatchTimer);
    expiryWatchTimer = null;
  }
}

function startExpiryWatcher(win) {
  stopExpiryWatcher();
  if (isAdminApp()) return;

  let ticks = 0;
  expiryWatchTimer = setInterval(async () => {
    if (!win || win.isDestroyed()) return;
    const cfg = readDeviceConfig();
    if (!cfg) return;

    const currentUrl = win.webContents.getURL() || '';
    if (currentUrl.includes('expired.html') || currentUrl.includes('launcher.html')) {
      return;
    }

    const check = evaluateLocalLicense(cfg);
    if (check.locked) {
      const online = await checkServerReachable(cfg.serverUrl);
      await showExpiredLockScreen(win, cfg, check, online);
      return;
    }

    ticks += 1;
    // Persist monotonic timestamp roughly every 60s
    if (ticks % 3 === 0) {
      try {
        writeDeviceConfig(cfg);
      } catch {
        // ignore disk write glitch
      }
    }
  }, 20 * 1000);
}

function buildAppMenu() {
  const adminMode = isAdminApp();
  const defaults = readBundleDefaults();

  if (adminMode) {
    const adminTemplate = [
      {
        label: 'Dominal Admin',
        submenu: [
          {
            label: 'SaaS Admin Console (/admin)',
            accelerator: 'CmdOrCtrl+Shift+A',
            click: () => {
              if (mainWindow) mainWindow.loadURL(`${defaults.defaultServerUrl}/admin`);
            },
          },
          {
            label: 'First-Time Platform Setup (/setup)',
            click: () => {
              if (mainWindow) mainWindow.loadURL(`${defaults.defaultServerUrl}/setup`);
            },
          },
          {
            label: 'Reload Console',
            accelerator: 'CmdOrCtrl+R',
            click: () => {
              if (mainWindow) mainWindow.webContents.reload();
            },
          },
          { type: 'separator' },
          { role: 'quit', label: 'Exit Dominal Admin' },
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: 'View',
        submenu: [
          { role: 'togglefullscreen' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(adminTemplate));
    return;
  }

  const cfg = readDeviceConfig();
  const template = [
    {
      label: 'Terminal',
      submenu: [
        {
          label: 'Billing Terminal (/pos)',
          enabled: Boolean(cfg),
          accelerator: 'CmdOrCtrl+Shift+B',
          click: () => {
            const current = readDeviceConfig();
            if (current && mainWindow) {
              const check = evaluateLocalLicense(current);
              if (check.locked) {
                void showExpiredLockScreen(mainWindow, current, check, false);
                return;
              }
              mainWindow.loadURL(`${current.serverUrl}/pos`);
            }
          },
        },
        {
          label: 'Tables Floor Plan',
          enabled: Boolean(cfg),
          click: () => {
            const current = readDeviceConfig();
            if (current && mainWindow) {
              const check = evaluateLocalLicense(current);
              if (check.locked) {
                void showExpiredLockScreen(mainWindow, current, check, false);
                return;
              }
              mainWindow.loadURL(`${current.serverUrl}/tables`);
            }
          },
        },
        {
          label: 'Reload Terminal',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            if (mainWindow) mainWindow.webContents.reload();
          },
        },
        {
          label: 'Print Receipt / KOT',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            if (mainWindow) mainWindow.webContents.print({ silent: false, printBackground: true });
          },
        },
        { type: 'separator' },
        {
          label: 'Terminal & Subscription Details...',
          click: () => {
            const current = readDeviceConfig();
            if (!current) {
              dialog.showMessageBox(mainWindow, {
                type: 'info',
                title: 'Terminal Not Activated',
                message: 'This computer is waiting for first-time Dominal SaaS Admin activation.',
              });
              return;
            }
            const expIst = current.planExpiresAt
              ? `${new Date(current.planExpiresAt).toLocaleString('en-IN', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: 'Asia/Kolkata',
                })} IST`
              : 'Not synced';
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Dominal Cloud POS Terminal',
              message: `${current.restaurantName} (${current.restaurantCode})`,
              detail: [
                `Outlet: ${current.outletName || 'Main Branch'}`,
                `Plan: ${current.planTier === 'pos_waiter_kds' ? 'Plan 2 (POS + Waiter + KDS)' : 'Plan 1 (Only POS)'}`,
                `6:00 AM Expiry: ${expIst}`,
                `Bound Login: ${current.terminalEmail}`,
                `Device ID: ${current.deviceId}`,
                `Device Name: ${current.terminalName || 'Counter PC'}`,
                `Server: ${current.serverUrl}`,
                `Activated: ${current.activatedAt || ''}`,
              ].join('\n'),
            });
          },
        },
        {
          label: 'Subscription Lock / Unlock Window...',
          enabled: Boolean(cfg),
          click: async () => {
            const current = readDeviceConfig();
            if (current && mainWindow) {
              const online = await checkServerReachable(current.serverUrl);
              await showExpiredLockScreen(
                mainWindow,
                current,
                {
                  reason: 'expired_6am',
                  message: 'Manual subscription unlock & validity status window.',
                },
                online
              );
            }
          },
        },
        {
          label: 'Admin: Reset / Switch Restaurant...',
          click: () => {
            if (mainWindow) {
              mainWindow.loadFile(path.join(__dirname, 'launcher.html'), {
                query: { mode: 'reset' },
              });
            }
          },
        },
        { type: 'separator' },
        { role: 'quit', label: 'Exit Application' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'togglefullscreen' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function attachNavigationGuards(win) {
  const adminMode = isAdminApp();
  const forbiddenInPosExe = ['/admin', '/setup'];

  win.webContents.on('will-navigate', (event, targetUrl) => {
    const defaults = readBundleDefaults();
    const cfg = adminMode ? { serverUrl: defaults.defaultServerUrl } : readDeviceConfig();
    if (!cfg) return;
    try {
      const target = new URL(targetUrl);
      const server = new URL(cfg.serverUrl);
      if (target.origin !== server.origin) {
        event.preventDefault();
        return;
      }
      if (
        !adminMode &&
        forbiddenInPosExe.some((p) => target.pathname === p || target.pathname.startsWith(p + '/'))
      ) {
        event.preventDefault();
        dialog.showMessageBox(win, {
          type: 'warning',
          title: 'Restricted Area',
          message: 'Dominal SaaS Admin portal cannot be accessed from a restaurant POS terminal.',
        });
      }
    } catch {
      // ignore non-http URLs such as file:// launcher or expired.html
    }
  });

  win.webContents.on('did-navigate', (_event, url) => {
    if (adminMode) return;
    const cfg = readDeviceConfig();
    if (!cfg) return;
    try {
      const parsed = new URL(url);
      const server = new URL(cfg.serverUrl);
      if (
        parsed.origin === server.origin &&
        parsed.pathname === '/login' &&
        !parsed.searchParams.has('code')
      ) {
        const nextUrl = new URL(`${cfg.serverUrl}/login`);
        nextUrl.searchParams.set('code', cfg.restaurantCode);
        nextUrl.searchParams.set('restaurant', cfg.restaurantName || '');
        if (cfg.terminalEmail) nextUrl.searchParams.set('email', cfg.terminalEmail);
        win.loadURL(nextUrl.toString());
      }
    } catch {
      // ignore
    }
  });

  win.webContents.on('did-fail-load', async (_event, errorCode, errorDesc, validatedUrl) => {
    if (!validatedUrl || validatedUrl.startsWith('file://')) return;
    if (errorCode === -102 || errorCode === -105 || errorCode === -106 || errorCode === -118) {
      if (adminMode) {
        const choice = await dialog.showMessageBox(win, {
          type: 'error',
          title: 'Cannot Reach Dominal Server',
          message: `Unable to reach ${validatedUrl}`,
          detail: `${errorDesc}\n\nVerify your server is running and connected.`,
          buttons: ['Retry', 'Exit'],
          defaultId: 0,
        });
        if (choice.response === 0) {
          win.loadURL(validatedUrl);
        } else {
          app.quit();
        }
        return;
      }

      const cfg = readDeviceConfig();
      if (cfg) {
        const check = evaluateLocalLicense(cfg);
        if (check.locked) {
          await showExpiredLockScreen(win, cfg, check, false);
          return;
        }
      }

      dialog
        .showMessageBox(win, {
          type: 'error',
          title: 'Cannot Reach Dominal Server (Offline)',
          message: `Unable to connect to ${validatedUrl}`,
          detail: `${errorDesc}\n\nCheck internet connection or verify that the Dominal server is online.`,
          buttons: ['Retry', 'Subscription / Unlock Window', 'Admin: Change Server URL'],
          defaultId: 0,
        })
        .then(async ({ response }) => {
          if (response === 0) {
            win.loadURL(validatedUrl);
          } else if (response === 1 && cfg) {
            await showExpiredLockScreen(
              win,
              cfg,
              {
                reason: 'expired_6am',
                message: 'Server unreachable (offline). Enter Unlock Code or check connection.',
              },
              false
            );
          } else {
            win.loadFile(path.join(__dirname, 'launcher.html'), {
              query: { mode: 'reset' },
            });
          }
        });
    }
  });
}

async function verifyTerminalAndBoot(win, cfg) {
  if (!cfg || !cfg.deviceId || !cfg.deviceSecret) {
    clearDeviceConfig();
    await win.loadFile(path.join(__dirname, 'launcher.html'), {
      query: cfg
        ? { notice: 'Terminal credentials were incomplete and require Dominal Admin activation.' }
        : {},
    });
    return;
  }

  try {
    const res = await fetchWithTimeout(
      `${cfg.serverUrl}/api/desktop/status`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: cfg.deviceId,
          deviceSecret: cfg.deviceSecret,
          appVersion: app.getVersion(),
          machineHostname: os.hostname(),
        }),
      },
      6500
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.valid) {
      if (
        res.status === 401 ||
        res.status === 403 ||
        res.status === 404 ||
        ['not_registered', 'invalid_secret', 'revoked', 'restaurant_missing', 'staff_inactive'].includes(
          data.reason
        )
      ) {
        clearDeviceConfig();
        const ses = session.fromPartition(CLIENT_PARTITION);
        await ses.clearStorageData({ storages: ['cookies', 'localstorage'] });
        buildAppMenu();
        win.setTitle('Dominal Cloud POS · Terminal Setup');
        await win.loadFile(path.join(__dirname, 'launcher.html'), {
          query: {
            notice:
              data.message ||
              'This PC terminal is not registered or was revoked in Supabase. Dominal Admin activation is required.',
          },
        });
        return;
      }

      throw new Error(data.message || `Server returned HTTP ${res.status}`);
    }

    const serverNowMs = Number(data.serverNowMs) || Date.now();
    clockOffsetMs = serverNowMs - Date.now();
    const resolvedExpiry =
      data.planExpiresAt || data.restaurant?.plan_expires_at || cfg.planExpiresAt || null;

    const updatedCfg = writeDeviceConfig({
      ...cfg,
      restaurantName: data.restaurant.name,
      planTier: data.restaurant.plan_tier,
      outletName: data.outlet?.name || cfg.outletName,
      planExpiresAt: resolvedExpiry,
      suspendedLocally: Boolean(data.suspended),
      lastSeenUtcMs: Math.max(Number(cfg.lastSeenUtcMs || 0), serverNowMs),
    });
    buildAppMenu();
    win.setTitle(`${updatedCfg.restaurantName} · Dominal Cloud POS`);

    const isExpired =
      Boolean(data.expired) ||
      data.reason === 'expired' ||
      data.reason === 'expired_6am' ||
      (resolvedExpiry && serverNowMs >= Date.parse(resolvedExpiry));

    if (isExpired) {
      await showExpiredLockScreen(
        win,
        updatedCfg,
        {
          reason: 'expired_6am',
          message:
            data.message ||
            'Subscription window ended at 6:00 AM. Call Dominal Technology (dominal.in) for Admin unlock.',
        },
        true
      );
      return;
    }

    if (data.suspended) {
      await showExpiredLockScreen(
        win,
        updatedCfg,
        {
          reason: 'suspended',
          message:
            data.message ||
            'Service is currently stopped/suspended by Dominal Technology (dominal.in).',
        },
        true
      );
      return;
    }

    await win.loadURL(`${updatedCfg.serverUrl}/`);
  } catch (err) {
    // Offline fallback: verify cached expiry / 6:00 AM cutoff & anti-tamper guard immediately
    const localCheck = evaluateLocalLicense(cfg);
    if (localCheck.locked) {
      await showExpiredLockScreen(win, cfg, localCheck, false);
      return;
    }

    const choice = await dialog.showMessageBox(win, {
      type: 'error',
      title: 'Cannot Reach Dominal Cloud Server',
      message: `Could not verify this terminal with ${cfg.serverUrl}`,
      detail: `${err?.message || 'Network offline'}\n\nSubscription appears active locally, but the cloud server is unreachable.`,
      buttons: ['Retry Verification', 'Open Unlock / Expiry Window', 'Admin: Change Server / Reset'],
      defaultId: 0,
    });

    if (choice.response === 0) {
      await verifyTerminalAndBoot(win, cfg);
    } else if (choice.response === 1) {
      await showExpiredLockScreen(
        win,
        cfg,
        {
          reason: 'offline_unverified',
          message: 'Offline mode: enter a Dominal Unlock Code or reconnect internet.',
        },
        false
      );
    } else {
      await win.loadFile(path.join(__dirname, 'launcher.html'), {
        query: { mode: 'reset' },
      });
    }
  }
}

function createWindow() {
  const adminMode = isAdminApp();
  const defaults = readBundleDefaults();
  const cfg = adminMode ? null : readDeviceConfig();

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: adminMode
      ? 'Dominal SaaS Admin Console · dominal.in'
      : cfg
        ? `${cfg.restaurantName} · Dominal Cloud POS`
        : 'Dominal Cloud POS · Terminal Setup',
    icon: path.join(__dirname, 'assets', adminMode ? 'admin-icon.ico' : 'icon.ico'),
    backgroundColor: '#0B1120',
    autoHideMenuBar: false,
    webPreferences: {
      partition: adminMode ? ADMIN_PARTITION : CLIENT_PARTITION,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  attachNavigationGuards(mainWindow);
  buildAppMenu();

  if (adminMode) {
    void mainWindow.loadURL(`${defaults.defaultServerUrl}/admin`);
  } else {
    startExpiryWatcher(mainWindow);
    if (cfg) {
      void verifyTerminalAndBoot(mainWindow, cfg);
    } else {
      void mainWindow.loadFile(path.join(__dirname, 'launcher.html'));
    }
  }

  mainWindow.on('closed', () => {
    stopExpiryWatcher();
    mainWindow = null;
  });
}

// IPC handlers
ipcMain.handle('desktop:get-defaults', () => {
  const defaults = readBundleDefaults();
  const cfg = readDeviceConfig();
  return {
    defaultServerUrl: cfg?.serverUrl || defaults.defaultServerUrl || 'https://resto.dominal.in',
    currentConfig: cfg,
    deviceId: getOrCreateDeviceId(),
    machineHostname: os.hostname(),
  };
});

ipcMain.handle('desktop:activate', async (_event, payload) => {
  const serverUrl = normalizeServerUrl(payload.serverUrl);
  const deviceId = getOrCreateDeviceId();
  const machineHostname = os.hostname();
  const osPlatform = `${process.platform}-${process.arch}`;
  const appVersion = app.getVersion();

  const res = await fetchWithTimeout(
    `${serverUrl}/api/desktop/activate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adminEmail: payload.adminEmail,
        adminPassword: payload.adminPassword,
        restaurantCode: payload.restaurantCode,
        deviceId,
        machineHostname,
        osPlatform,
        appVersion,
        deviceMode: payload.deviceMode,
        terminalEmail: payload.terminalEmail,
        terminalPassword: payload.terminalPassword,
        terminalName: payload.terminalName,
        terminalFullName: payload.terminalFullName,
        terminalRole: payload.terminalRole,
        terminalPin: payload.terminalPin,
      }),
    },
    10000
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Server responded with HTTP ${res.status}`);
  }

  const serverNowMs = Number(data.serverNowMs) || Date.now();
  clockOffsetMs = serverNowMs - Date.now();

  const nextConfig = writeDeviceConfig({
    serverUrl,
    terminalId: data.terminalId,
    deviceId: data.deviceId,
    deviceSecret: data.deviceSecret,
    restaurantId: data.restaurant.id,
    restaurantCode: data.restaurant.code,
    restaurantName: data.restaurant.name,
    outletId: data.outlet.id,
    outletName: data.outlet.name,
    planTier: data.restaurant.plan_tier,
    planExpiresAt:
      data.planExpiresAt || data.restaurant.plan_expires_at || compute6AmExpiryAfterDays(30, serverNowMs),
    suspendedLocally: false,
    lastSeenUtcMs: serverNowMs,
    terminalEmail: data.terminalEmail,
    terminalName: payload.terminalName || 'Main POS Terminal',
    staffRole: data.staffRole,
    activatedAt: new Date().toISOString(),
  });

  buildAppMenu();

  const ses = session.fromPartition(CLIENT_PARTITION);
  await ses.clearStorageData({ storages: ['cookies', 'localstorage'] });

  if (mainWindow) {
    mainWindow.setTitle(`${nextConfig.restaurantName} · Dominal Cloud POS`);
    const hashParams = new URLSearchParams({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      next: '/',
    });
    await mainWindow.loadURL(`${serverUrl}/desktop-connect#${hashParams.toString()}`);
  }

  return { ok: true, restaurant: data.restaurant };
});

ipcMain.handle('desktop:reset', async (_event, payload) => {
  const cfg = readDeviceConfig();
  const serverUrl = normalizeServerUrl(payload.serverUrl || cfg?.serverUrl || readBundleDefaults().defaultServerUrl);
  const res = await fetchWithTimeout(
    `${serverUrl}/api/desktop/verify-admin`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adminEmail: payload.adminEmail,
        adminPassword: payload.adminPassword,
        deviceId: cfg?.deviceId,
        deviceSecret: cfg?.deviceSecret,
      }),
    },
    8000
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Dominal SaaS Admin verification failed.');
  }

  clearDeviceConfig();
  const ses = session.fromPartition(CLIENT_PARTITION);
  await ses.clearStorageData({ storages: ['cookies', 'localstorage'] });
  buildAppMenu();

  if (mainWindow) {
    mainWindow.setTitle('Dominal Cloud POS · Terminal Setup');
    await mainWindow.loadFile(path.join(__dirname, 'launcher.html'));
  }

  return { ok: true };
});

ipcMain.handle('desktop:cancel-reset', async () => {
  const cfg = readDeviceConfig();
  if (cfg && mainWindow) {
    const check = evaluateLocalLicense(cfg);
    if (check.locked) {
      await showExpiredLockScreen(mainWindow, cfg, check, false);
      return;
    }
    await mainWindow.loadURL(`${cfg.serverUrl}/pos`);
  }
});

ipcMain.handle('desktop:get-lock-context', async () => {
  const cfg = readDeviceConfig();
  const serverUrl = cfg?.serverUrl || lastLockContext.serverUrl || readBundleDefaults().defaultServerUrl;
  const online = await checkServerReachable(serverUrl);
  return {
    ...lastLockContext,
    restaurantName: cfg?.restaurantName || lastLockContext.restaurantName || 'Dominal POS',
    restaurantCode: cfg?.restaurantCode || lastLockContext.restaurantCode || '—',
    planExpiresAt: cfg?.planExpiresAt || lastLockContext.planExpiresAt || null,
    deviceId: cfg?.deviceId || lastLockContext.deviceId || getOrCreateDeviceId(),
    online,
  };
});

ipcMain.handle('desktop:check-online', async () => {
  const cfg = readDeviceConfig();
  const serverUrl = cfg?.serverUrl || readBundleDefaults().defaultServerUrl;
  const online = await checkServerReachable(serverUrl);
  return { online };
});

ipcMain.handle('desktop:retry-boot', async () => {
  const cfg = readDeviceConfig();
  if (!cfg || !mainWindow) {
    throw new Error('Terminal is not activated yet.');
  }
  await verifyTerminalAndBoot(mainWindow, cfg);
  return { ok: true };
});

ipcMain.handle('desktop:unlock-offline', async (_event, payload) => {
  const cfg = readDeviceConfig();
  if (!cfg) {
    throw new Error('No bound restaurant configuration found on this PC.');
  }

  const verified = verifyOfflineUnlockInput(payload?.codeOrPassword, cfg);
  clockOffsetMs = 0;

  let syncedExpiry = verified.planExpiresAt;
  let serverSynced = false;

  // Best-effort sync to Dominal Cloud / Supabase if reachable
  try {
    const syncBody =
      verified.kind === 'token'
        ? {
            unlockToken: verified.token,
            deviceId: cfg.deviceId,
            deviceSecret: cfg.deviceSecret,
          }
        : {
            masterKey: verified.masterKey,
            deviceId: cfg.deviceId,
            deviceSecret: cfg.deviceSecret,
            extendDays: 30,
          };

    const res = await fetchWithTimeout(
      `${cfg.serverUrl}/api/desktop/unlock`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(syncBody),
      },
      4500
    );

    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data.planExpiresAt) syncedExpiry = data.planExpiresAt;
      if (data.serverNowMs) clockOffsetMs = Number(data.serverNowMs) - Date.now();
      serverSynced = true;
    }
  } catch {
    // Expected when truly offline: keep offline unlock locally
  }

  const updated = writeDeviceConfig({
    ...cfg,
    planExpiresAt: syncedExpiry,
    suspendedLocally: false,
    lastSeenUtcMs: Date.now(),
  });
  buildAppMenu();

  if (serverSynced && mainWindow) {
    mainWindow.setTitle(`${updated.restaurantName} · Dominal Cloud POS`);
    await mainWindow.loadURL(`${updated.serverUrl}/`);
  }

  return {
    ok: true,
    planExpiresAt: syncedExpiry,
    serverSynced,
  };
});

ipcMain.handle('desktop:unlock-online', async (_event, payload) => {
  const cfg = readDeviceConfig();
  if (!cfg) {
    throw new Error('No bound restaurant configuration found on this PC.');
  }

  const res = await fetchWithTimeout(
    `${cfg.serverUrl}/api/desktop/unlock`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adminEmail: payload?.adminEmail,
        adminPassword: payload?.adminPassword,
        deviceId: cfg.deviceId,
        deviceSecret: cfg.deviceSecret,
        extendDays: Number(payload?.extendDays || 30),
      }),
    },
    8000
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Dominal Admin unlock failed.');
  }

  const serverNowMs = Number(data.serverNowMs) || Date.now();
  clockOffsetMs = serverNowMs - Date.now();

  const updated = writeDeviceConfig({
    ...cfg,
    planExpiresAt: data.planExpiresAt,
    suspendedLocally: false,
    lastSeenUtcMs: serverNowMs,
  });
  buildAppMenu();

  if (mainWindow) {
    mainWindow.setTitle(`${updated.restaurantName} · Dominal Cloud POS`);
    await mainWindow.loadURL(`${updated.serverUrl}/`);
  }

  return {
    ok: true,
    planExpiresAt: data.planExpiresAt,
  };
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
