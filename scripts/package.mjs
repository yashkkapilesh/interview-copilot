#!/usr/bin/env node
// @ts-check
/**
 * Build a Chrome Web Store-ready zip (dist/interview-copilot-<version>.zip)
 * with a zero-dependency ZIP writer. Only the files the extension needs are
 * included: manifest.json, icons/ and src/. The zip is reproducible (fixed
 * timestamps, sorted entries). Run: npm run package
 */
import { deflateRawSync } from 'node:zlib';
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from './gen-icons.mjs';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
const INCLUDE = ['manifest.json', 'icons', 'src'];
const EXCLUDE = [/(^|\/)\./, /\.map$/, /(^|\/)Thumbs\.db$/];
const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 5;
const DOS_TIME = 0;

/**
 * List extension files (POSIX paths relative to root), sorted.
 * @param {string} root
 * @returns {string[]}
 */
export function collectFiles(root = ROOT) {
  /** @type {string[]} */
  const out = [];
  /** @param {string} p */
  const walk = (p) => {
    const st = statSync(p);
    if (st.isDirectory()) for (const name of readdirSync(p)) walk(join(p, name));
    else out.push(relative(root, p).split(sep).join('/'));
  };
  for (const entry of INCLUDE) walk(join(root, entry));
  return out.filter((f) => !EXCLUDE.some((re) => re.test(f))).sort();
}

/**
 * Create a ZIP archive (deflate) from in-memory entries.
 * @param {{ name: string, data: Buffer }[]} entries
 * @returns {Buffer}
 */
export function buildZip(entries) {
  /** @type {Buffer[]} */
  const locals = [];
  /** @type {Buffer[]} */
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const comp = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, comp);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

function main() {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  if (manifest.version !== pkg.version) {
    console.error(`manifest.json version ${manifest.version} != package.json version ${pkg.version}`);
    process.exit(1);
  }
  const files = collectFiles();
  const zip = buildZip(files.map((name) => ({ name, data: readFileSync(join(ROOT, name)) })));
  mkdirSync(join(ROOT, 'dist'), { recursive: true });
  const out = join(ROOT, 'dist', `interview-copilot-${manifest.version}.zip`);
  writeFileSync(out, zip);
  console.log(`Packed ${files.length} files (${(zip.length / 1024).toFixed(1)} KiB) -> ${relative(ROOT, out)}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
