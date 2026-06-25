'use strict';
// Generates on-brand app icons (indigo gradient + ascending bars) as PNGs,
// plus an SVG favicon. Run once: `node scripts/gen-icons.js`. Pure Node, no deps.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, '..', 'public');

// --- minimal PNG encoder (truecolor + alpha) ---
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // color type RGBA
  // raw with filter byte 0 per scanline
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

const lerp = (a, b, t) => a + (b - a) * t;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function drawIcon(N) {
  const rgba = Buffer.alloc(N * N * 4);
  const c0 = hex('#6366F1'); // top-left
  const c1 = hex('#312E81'); // bottom-right
  // ascending bars (relative coords)
  const baseline = 0.74, top = 0.04;
  const bars = [
    { x: 0.27, w: 0.13, h: 0.30 },
    { x: 0.435, w: 0.13, h: 0.46 },
    { x: 0.60, w: 0.13, h: 0.64 },
  ];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / (N - 1), v = y / (N - 1);
      const t = Math.min(1, (u + v) / 2);
      let r = lerp(c0[0], c1[0], t), g = lerp(c0[1], c1[1], t), b = lerp(c0[2], c1[2], t);
      // soft radial highlight near top-left
      const dh = Math.hypot(u - 0.22, v - 0.16);
      const hl = Math.max(0, 1 - dh / 0.5) * 38;
      r = Math.min(255, r + hl); g = Math.min(255, g + hl); b = Math.min(255, b + hl);
      // bars
      for (const bar of bars) {
        const bx0 = bar.x, bx1 = bar.x + bar.w;
        const by0 = baseline - bar.h, by1 = baseline;
        if (u >= bx0 && u <= bx1 && v >= by0 && v <= by1) {
          const a = 0.92; // blend the underlying gradient 92% toward white
          r = lerp(lerp(c0[0], c1[0], t) + hl, 255, a);
          g = lerp(lerp(c0[1], c1[1], t) + hl, 255, a);
          b = lerp(lerp(c0[2], c1[2], t) + hl, 255, a);
        }
      }
      const i = (y * N + x) * 4;
      rgba[i] = Math.round(r); rgba[i + 1] = Math.round(g); rgba[i + 2] = Math.round(b); rgba[i + 3] = 255;
    }
  }
  return encodePng(N, N, rgba);
}

fs.writeFileSync(path.join(OUT, 'icon-180.png'), drawIcon(180));
fs.writeFileSync(path.join(OUT, 'icon-192.png'), drawIcon(192));
fs.writeFileSync(path.join(OUT, 'icon-512.png'), drawIcon(512));

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#6366F1"/><stop offset="1" stop-color="#312E81"/></linearGradient></defs>
  <rect width="64" height="64" rx="14" fill="url(#g)"/>
  <g fill="#fff"><rect x="17" y="30" width="8" height="17" rx="2"/>
  <rect x="28" y="22" width="8" height="25" rx="2"/>
  <rect x="39" y="14" width="8" height="33" rx="2"/></g>
</svg>`;
fs.writeFileSync(path.join(OUT, 'favicon.svg'), favicon);

console.log('[icons] wrote icon-180.png, icon-192.png, icon-512.png, favicon.svg →', OUT);
