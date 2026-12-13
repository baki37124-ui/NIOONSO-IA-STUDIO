import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Pure-Node PNG encoder for PWA icons (192x192, 512x512, maskable 512x512, apple-touch-icon 180x180, favicon 32x32)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter none
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderOkapiIcon(size, maskable = false, rounded = true) {
  const buf = Buffer.alloc(size * size * 4);
  const yellow = [0xf2, 0xb7, 0x05, 255];
  const brown = [0x3b, 0x2a, 0x1a, 255];
  const ivory = [0xff, 0xf8, 0xe7, 255];
  const dark = [0x1a, 0x1a, 0x1a, 255];
  const transp = [0, 0, 0, 0];

  const scale = maskable ? 0.72 : 0.92;
  const radius = rounded && !maskable ? size * 0.22 : 0;

  function inRoundedRect(x, y) {
    if (radius <= 0) return true;
    const dx = Math.max(radius - x, 0, x - (size - 1 - radius));
    const dy = Math.max(radius - y, 0, y - (size - 1 - radius));
    return dx * dx + dy * dy <= radius * radius;
  }

  function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
    const v0x = cx - ax, v0y = cy - ay;
    const v1x = bx - ax, v1y = by - ay;
    const v2x = px - ax, v2y = py - ay;
    const dot00 = v0x * v0x + v0y * v0y;
    const dot01 = v0x * v1x + v0y * v1y;
    const dot02 = v0x * v2x + v0y * v2y;
    const dot11 = v1x * v1x + v1y * v1y;
    const dot12 = v1x * v2x + v1y * v2y;
    const invDenom = 1 / (dot00 * dot11 - dot01 * dot01);
    const u = (dot11 * dot02 - dot01 * dot12) * invDenom;
    const v = (dot00 * dot12 - dot01 * dot02) * invDenom;
    return u >= 0 && v >= 0 && u + v <= 1;
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      if (!inRoundedRect(x, y)) {
        buf.set(transp, idx);
        continue;
      }
      let color = yellow;
      // Normalize to 512x512 centered coordinate space
      const nx = ((x / size) - 0.5) / scale * 512 + 256;
      const ny = ((y / size) - 0.5) / scale * 512 + 256;

      // Subtle globe / world motif ("L'Okapi du monde")
      const distCenter = Math.hypot(nx - 256, ny - 256);
      const onGlobeRing = Math.abs(distCenter - 196) <= 5;
      const onMeridian = distCenter <= 196 && (Math.abs(((nx - 256) / 108) ** 2 + ((ny - 256) / 196) ** 2 - 1) <= 0.08);
      const onParallel = distCenter <= 196 && (Math.abs(ny - 192) <= 3 || Math.abs(ny - 256) <= 3 || Math.abs(ny - 320) <= 3);
      if (onGlobeRing || onMeridian || onParallel) {
        color = [0xb8, 0x86, 0x0b, 255];
      }

      // Ears
      const leftEar = pointInTriangle(nx, ny, 175, 185, 88, 76, 198, 146);
      const rightEar = pointInTriangle(nx, ny, 337, 185, 424, 76, 314, 146);
      const leftInner = pointInTriangle(nx, ny, 170, 168, 114, 96, 184, 146);
      const rightInner = pointInTriangle(nx, ny, 342, 168, 398, 96, 328, 146);

      // Ossicones
      const leftHorn = pointInTriangle(nx, ny, 212, 132, 206, 82, 232, 126);
      const rightHorn = pointInTriangle(nx, ny, 300, 132, 306, 82, 280, 126);

      // Neck trapezoid
      const inNeck = ny >= 335 && ny <= 465 && Math.abs(nx - 256) <= 68 + (ny - 335) * 0.16;

      // Head oval + muzzle
      const dxH = (nx - 256) / 86;
      const dyH = (ny - 216) / 96;
      const inHead = dxH * dxH + dyH * dyH <= 1;
      const dxM = (nx - 256) / 44;
      const dyM = (ny - 306) / 76;
      const inMuzzle = dxM * dxM + dyM * dyM <= 1;

      if (leftEar || rightEar || leftHorn || rightHorn || inNeck || inHead || inMuzzle) {
        color = brown;
      }
      if (leftInner || rightInner) {
        color = ivory;
      }
      // Neck stripes
      if (inNeck && ((ny > 384 && ny < 398 && Math.abs(nx - 256) > 34) || (ny > 422 && ny < 436 && Math.abs(nx - 256) > 30))) {
        color = ivory;
      }
      // Cheek ivory patches
      const lc = ((nx - 190) / 14) ** 2 + ((ny - 262) / 28) ** 2 <= 1;
      const rc = ((nx - 322) / 14) ** 2 + ((ny - 262) / 28) ** 2 <= 1;
      if (lc || rc) color = ivory;

      // Eyes
      const le = (nx - 214) ** 2 + (ny - 214) ** 2 <= 11 ** 2;
      const re = (nx - 298) ** 2 + (ny - 214) ** 2 <= 11 ** 2;
      if (le || re) color = ivory;
      const lep = (nx - 214) ** 2 + (ny - 214) ** 2 <= 5.5 ** 2;
      const rep = (nx - 298) ** 2 + (ny - 214) ** 2 <= 5.5 ** 2;
      if (lep || rep) color = dark;

      // Nostrils
      const ln = (nx - 242) ** 2 + (ny - 344) ** 2 <= 6 ** 2;
      const rn = (nx - 270) ** 2 + (ny - 344) ** 2 <= 6 ** 2;
      if (ln || rn) color = dark;

      buf.set(color, idx);
    }
  }
  return encodePNG(size, size, buf);
}

const outDir = path.resolve(process.cwd(), 'public');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'pwa-192x192.png'), renderOkapiIcon(192, false, true));
fs.writeFileSync(path.join(outDir, 'pwa-512x512.png'), renderOkapiIcon(512, false, true));
fs.writeFileSync(path.join(outDir, 'pwa-maskable-512x512.png'), renderOkapiIcon(512, true, false));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), renderOkapiIcon(180, false, false));
fs.writeFileSync(path.join(outDir, 'favicon.ico'), renderOkapiIcon(32, false, true));
console.log('Generated PWA PNG icons in public/');
