import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Generates a crisp 256x256 crimson/rose rounded square PNG wrapped in a valid Windows .ico file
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

const size = 256;
const raw = Buffer.alloc(size * (size * 4 + 1));
const radius = 56;

for (let y = 0; y < size; y++) {
  const rowOffset = y * (size * 4 + 1);
  raw[rowOffset] = 0;
  for (let x = 0; x < size; x++) {
    const px = rowOffset + 1 + x * 4;
    const dx = Math.max(0, Math.abs(x - size / 2 + 0.5) - (size / 2 - radius));
    const dy = Math.max(0, Math.abs(y - size / 2 + 0.5) - (size / 2 - radius));
    const dist = Math.hypot(dx, dy);
    if (dist > radius) {
      raw[px] = 0;
      raw[px + 1] = 0;
      raw[px + 2] = 0;
      raw[px + 3] = 0;
      continue;
    }

    // Crimson to Rose gradient background
    const t = (x + y) / (size * 2);
    let r = Math.round(225 - t * 28);
    let g = Math.round(29 + t * 20);
    let b = Math.round(72 + t * 18);

    // Draw clean minimalist white "P" / POS card glyph in center
    const cx = x - size / 2;
    const cy = y - size / 2;
    const inStem = cx >= -42 && cx <= -20 && cy >= -56 && cy <= 58;
    const inTopBar = cx >= -42 && cx <= 16 && cy >= -56 && cy <= -34;
    const inMidBar = cx >= -42 && cx <= 16 && cy >= -6 && cy <= 16;
    const bowlDist = Math.hypot(cx - 14, cy + 20);
    const inBowl = cx >= 8 && bowlDist <= 36 && bowlDist >= 14;
    const inDot = Math.hypot(cx - 32, cy - 42) <= 14;

    if (inStem || inTopBar || inMidBar || inBowl) {
      r = 255;
      g = 255;
      b = 255;
    } else if (inDot) {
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
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA

const idat = zlib.deflateSync(raw);
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk('IHDR', ihdr),
  pngChunk('IDAT', idat),
  pngChunk('IEND', Buffer.alloc(0)),
]);

// Wrap PNG inside a standard single-entry Windows ICO container
const icoHeader = Buffer.alloc(6 + 16);
icoHeader.writeUInt16LE(0, 0); // reserved
icoHeader.writeUInt16LE(1, 2); // type: ICO
icoHeader.writeUInt16LE(1, 4); // count: 1
icoHeader[6] = 0; // width 256
icoHeader[7] = 0; // height 256
icoHeader[8] = 0; // palette
icoHeader[9] = 0; // reserved
icoHeader.writeUInt16LE(1, 10); // color planes
icoHeader.writeUInt16LE(32, 12); // bits per pixel
icoHeader.writeUInt32LE(png.length, 14);
icoHeader.writeUInt32LE(22, 18); // offset of image data

const outPath = path.join(__dirname, 'assets', 'icon.ico');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, Buffer.concat([icoHeader, png]));
console.log('Generated icon:', outPath, '(' + png.length + ' bytes PNG)');
