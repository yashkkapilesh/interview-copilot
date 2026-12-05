#!/usr/bin/env node
// @ts-check
/**
 * Generate the extension icons (icon.svg + 16/32/48/128 px PNGs) with a tiny
 * pure-Node rasteriser and PNG encoder (node:zlib only). Run: npm run icons
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const OUT = fileURLToPath(new URL('../icons/', import.meta.url));

/**
 * The mark: a 4x3 coverage heatmap (topics down, time across) on the indigo
 * field. Flat steps of the same ramp the reports use; the conversation moves
 * through the topics, and one late cell is still empty.
 */
const INDIGO = [61, 31, 214];
const LEVELS = { 3: [255, 255, 255], 2: [185, 173, 245], 1: [126, 104, 234], 0: [80, 52, 222] };
const PATTERN = [
  [3, 2, 0, 0],
  [1, 3, 3, 1],
  [0, 0, 2, 3],
];
const CW = 20;
const CH = 24;
const GAP = 5;
const OX = (128 - (CW * 4 + GAP * 3)) / 2;
const OY = (128 - (CH * 3 + GAP * 2)) / 2;
/** Shapes on a 128x128 design grid, painted in order. */
const SHAPES = [
  { kind: 'rrect', x: 0, y: 0, w: 128, h: 128, r: 26, color: INDIGO },
  ...PATTERN.flatMap((row, ri) =>
    row.map((lvl, ci) => ({ kind: 'rrect', x: OX + ci * (CW + GAP), y: OY + ri * (CH + GAP), w: CW, h: CH, r: 3, color: LEVELS[/** @type {0|1|2|3} */ (lvl)] })),
  ),
];

/**
 * @param {any} s
 * @param {number} x
 * @param {number} y
 */
function inside(s, x, y) {
  if (s.kind === 'rrect') {
    if (x < s.x || y < s.y || x > s.x + s.w || y > s.y + s.h) return false;
    const cx = Math.min(Math.max(x, s.x + s.r), s.x + s.w - s.r);
    const cy = Math.min(Math.max(y, s.y + s.r), s.y + s.h - s.r);
    return (x - cx) ** 2 + (y - cy) ** 2 <= s.r ** 2;
  }
  const [[x1, y1], [x2, y2], [x3, y3]] = s.pts;
  const d1 = (x - x2) * (y1 - y2) - (x1 - x2) * (y - y2);
  const d2 = (x - x3) * (y2 - y3) - (x2 - x3) * (y - y3);
  const d3 = (x - x1) * (y3 - y1) - (x3 - x1) * (y - y1);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/**
 * Rasterise with 4x4 supersampling into RGBA.
 * @param {number} size
 * @returns {Buffer}
 */
export function rasterize(size) {
  const px = Buffer.alloc(size * size * 4);
  const ss = 4;
  for (let py = 0; py < size; py++) {
    for (let pxl = 0; pxl < size; pxl++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const x = ((pxl + (sx + 0.5) / ss) / size) * 128;
          const y = ((py + (sy + 0.5) / ss) / size) * 128;
          let col = null;
          for (const s of SHAPES) if (inside(s, x, y)) col = s.color;
          if (col) {
            r += col[0]; g += col[1]; b += col[2]; a += 1;
          }
        }
      }
      const i = (py * size + pxl) * 4;
      const n = ss * ss;
      px[i] = a ? Math.round(r / a) : 0;
      px[i + 1] = a ? Math.round(g / a) : 0;
      px[i + 2] = a ? Math.round(b / a) : 0;
      px[i + 3] = Math.round((a / n) * 255);
    }
  }
  return px;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** @param {Buffer} buf */
export function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * @param {string} type
 * @param {Buffer} data
 */
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/**
 * Encode RGBA pixels as a PNG.
 * @param {number} w
 * @param {number} h
 * @param {Buffer} rgba
 */
export function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function iconSvg() {
  const hex = (/** @type {number[]} */ c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  const body = SHAPES.map((s) =>
    s.kind === 'rrect'
      ? `  <rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="${s.r}" fill="${hex(s.color)}"/>`
      : `  <polygon points="${s.pts.map((p) => p.join(',')).join(' ')}" fill="${hex(s.color)}"/>`,
  ).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">\n<title>Interview Copilot</title>\n${body}\n</svg>\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'icon.svg'), iconSvg());
  for (const size of [16, 32, 48, 128]) {
    writeFileSync(join(OUT, `icon${size}.png`), encodePng(size, size, rasterize(size)));
  }
  console.log('Wrote icons/icon.svg and icon16/32/48/128.png');
}
