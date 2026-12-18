import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const envPath = path.join(root, '.env.local');
const desktopPublicPath = path.join(root, 'desktop', 'licensing-public.json');

function parseEnvMap(raw) {
  const map = new Map();
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=(.*)$/);
    if (m) map.set(m[1], m[2].trim());
  }
  return map;
}

const rawEnv = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
const envMap = parseEnvMap(rawEnv);
const additions = [];

let privB64 = envMap.get('DOMINAL_LICENSE_PRIVATE_KEY') || '';
let pubB64 = envMap.get('DOMINAL_LICENSE_PUBLIC_KEY') || '';

if (!privB64 || !pubB64) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
  privB64 = privateKey.toString('base64');
  pubB64 = publicKey.toString('base64');
  if (!envMap.get('DOMINAL_LICENSE_PRIVATE_KEY')) {
    additions.push(`DOMINAL_LICENSE_PRIVATE_KEY=${privB64}`);
  }
  if (!envMap.get('DOMINAL_LICENSE_PUBLIC_KEY')) {
    additions.push(`DOMINAL_LICENSE_PUBLIC_KEY=${pubB64}`);
  }
}

let masterKey = envMap.get('DOMINAL_OFFLINE_MASTER_KEY') || '';
let generatedNewMaster = false;
if (!masterKey) {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  masterKey = `DOMINAL-${suffix}`;
  additions.push(`DOMINAL_OFFLINE_MASTER_KEY=${masterKey}`);
  generatedNewMaster = true;
}

if (additions.length > 0) {
  const prefix = rawEnv.endsWith('\n') || rawEnv.length === 0 ? '' : '\n';
  fs.writeFileSync(
    envPath,
    rawEnv + prefix + '\n# Dominal Technology Offline Licensing (Ed25519 + Master Hash)\n' + additions.join('\n') + '\n',
    'utf8'
  );
}

const masterSalt = 'DOMINAL_MASTER_SALT_V1:';
const masterHash = crypto.createHash('sha256').update(masterSalt + masterKey).digest('hex');

fs.mkdirSync(path.dirname(desktopPublicPath), { recursive: true });
fs.writeFileSync(
  desktopPublicPath,
  JSON.stringify(
    {
      issuer: 'Dominal Technology (dominal.in)',
      publicKeySpkiBase64: pubB64,
      masterSalt,
      masterHashSha256: masterHash,
    },
    null,
    2
  ) + '\n',
  'utf8'
);

console.log('Ed25519 public key configured & desktop/licensing-public.json updated.');
if (generatedNewMaster) {
  console.log('Generated DOMINAL_OFFLINE_MASTER_KEY in .env.local:', masterKey);
} else {
  console.log('Used existing DOMINAL_OFFLINE_MASTER_KEY from .env.local to refresh hash.');
}
