import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

function buildDominalPng(size, accentTheme = 'rose') {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const radius = Math.round(size * 0.22);

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (size * 4 + 1);
    raw[rowOffset] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowOffset + 1 + x * 4;
      const dx = Math.max(0, Math.abs(x - size / 2 + 0.5) - (size / 2 - radius));
      const dy = Math.max(0, Math.abs(y - size / 2 + 0.5) - (size / 2 - radius));
      if (Math.hypot(dx, dy) > radius) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      const t = (x + y) / (size * 2);
      let r;
      let g;
      let b;
      if (accentTheme === 'indigo') {
        r = Math.round(79 - t * 18);
        g = Math.round(70 - t * 12);
        b = Math.round(229 - t * 25);
      } else {
        r = Math.round(225 - t * 28);
        g = Math.round(29 + t * 20);
        b = Math.round(72 + t * 18);
      }

      // Draw crisp white "D" + gold status dot centered in normalized [-0.5, 0.5] coords
      const nx = (x - size / 2) / size;
      const ny = (y - size / 2) / size;
      const inLeftStem = nx >= -0.2 && nx <= -0.1 && ny >= -0.24 && ny <= 0.24;
      const inTopArm = nx >= -0.2 && nx <= 0.04 && ny >= -0.24 && ny <= -0.14;
      const inBottomArm = nx >= -0.2 && nx <= 0.04 && ny >= 0.14 && ny <= 0.24;
      const arcDist = Math.hypot(nx - 0.02, ny);
      const inArc = nx >= 0.01 && arcDist <= 0.24 && arcDist >= 0.14;
      const inGoldDot = Math.hypot(nx - 0.2, ny + 0.18) <= 0.055;

      if (inLeftStem || inTopArm || inBottomArm || inArc) {
        r = 255;
        g = 255;
        b = 255;
      } else if (inGoldDot) {
        r = 253;
        g = 224;
        b = 71;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function writeIco(pngBuf, outPath) {
  const icoHeader = Buffer.alloc(22);
  icoHeader.writeUInt16LE(0, 0);
  icoHeader.writeUInt16LE(1, 2);
  icoHeader.writeUInt16LE(1, 4);
  icoHeader[6] = 0;
  icoHeader[7] = 0;
  icoHeader[8] = 0;
  icoHeader[9] = 0;
  icoHeader.writeUInt16LE(1, 10);
  icoHeader.writeUInt16LE(32, 12);
  icoHeader.writeUInt32LE(pngBuf.length, 14);
  icoHeader.writeUInt32LE(22, 18);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, Buffer.concat([icoHeader, pngBuf]));
}

const root = process.cwd();
const png192 = buildDominalPng(192, 'rose');
const png512 = buildDominalPng(512, 'rose');
const png256Client = buildDominalPng(256, 'rose');
const png256Admin = buildDominalPng(256, 'indigo');

fs.mkdirSync(path.join(root, 'public', 'icons'), { recursive: true });
fs.writeFileSync(path.join(root, 'public', 'icons', 'icon-192x192.png'), png192);
fs.writeFileSync(path.join(root, 'public', 'icons', 'icon-512x512.png'), png512);
writeIco(png256Client, path.join(root, 'desktop', 'assets', 'icon.ico'));
writeIco(png256Admin, path.join(root, 'desktop', 'assets', 'admin-icon.ico'));

console.log('Generated PWA icons & Client/Admin .ico assets');
