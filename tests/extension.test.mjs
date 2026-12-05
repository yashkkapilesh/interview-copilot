import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { allProviderHosts } from '../src/lib/providers/registry.js';
import { collectFiles, buildZip } from '../scripts/package.mjs';
import { encodePng, rasterize, crc32 } from '../scripts/gen-icons.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));

function walk(dir) {
  return readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
}

test('manifest: MV3, minimal permissions, no host_permissions, optional hosts match providers', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'offscreen', 'sidePanel', 'storage', 'tabCapture']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.deepEqual([...manifest.optional_host_permissions].sort(), allProviderHosts());
  assert.equal(manifest.background.type, 'module');
});

test('manifest: strict CSP with no remote code', () => {
  const csp = manifest.content_security_policy.extension_pages;
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /object-src 'none'/);
  assert.doesNotMatch(csp, /unsafe-|http:|\*/);
  const connect = /connect-src ([^;]+)/.exec(csp)[1].split(' ');
  for (const src of connect.slice(1)) assert.match(src, /^(https|wss):\/\/api\.(openai|deepgram)\.com$/);
});

test('every relative import in extension code resolves, and no Node built-ins leak into it', () => {
  const files = walk(join(ROOT, 'src')).filter((f) => f.endsWith('.js'));
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/from\s+'([^']+)'/g)) {
      assert.ok(!m[1].startsWith('node:'), `${f} imports ${m[1]}`);
      if (m[1].startsWith('.')) assert.ok(existsSync(join(dirname(f), m[1])), `${f} -> ${m[1]}`);
    }
  }
});

test('HTML pages reference existing local scripts and styles only', () => {
  for (const f of walk(join(ROOT, 'src')).filter((x) => x.endsWith('.html'))) {
    const html = readFileSync(f, 'utf8');
    for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      assert.ok(!/^[a-z]+:/i.test(m[1]), `${f}: remote ${m[1]}`);
      assert.ok(existsSync(join(dirname(f), m[1])), `${f}: missing ${m[1]}`);
    }
  }
});

test('offscreen keeps tab audio audible and the panel stops capture on close', () => {
  const off = readFileSync(join(ROOT, 'src/offscreen/offscreen.js'), 'utf8');
  assert.match(off, /tabSource\.connect\(ctx\.destination\)/);
  const bg = readFileSync(join(ROOT, 'src/background.js'), 'utf8');
  assert.match(bg, /onDisconnect/);
  assert.match(bg, /setBadgeText/);
});

test('package: zip contains the extension files only and round-trips', () => {
  const files = collectFiles(ROOT);
  assert.ok(files.includes('manifest.json'));
  assert.ok(files.includes('src/sidepanel/sidepanel.html'));
  assert.ok(files.includes('icons/icon128.png'));
  assert.ok(!files.some((f) => f.startsWith('tests/') || f.startsWith('bin/') || f.startsWith('.')));
  const data = Buffer.from('hello hello hello');
  const zip = buildZip([{ name: 'a.txt', data }]);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  const nameLen = zip.readUInt16LE(26);
  const csize = zip.readUInt32LE(18);
  assert.equal(zip.readUInt32LE(14), crc32(data));
  assert.deepEqual(inflateRawSync(zip.subarray(30 + nameLen, 30 + nameLen + csize)), data);
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
  assert.deepEqual(buildZip([{ name: 'a.txt', data }]), zip, 'reproducible');
});

test('icon PNG encoder writes valid PNGs and committed icons exist', () => {
  const png = encodePng(16, 16, rasterize(16));
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.readUInt32BE(16), 16);
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  for (const s of [16, 32, 48, 128]) assert.ok(existsSync(join(ROOT, `icons/icon${s}.png`)));
});

test('store copy and manifest description fit Chrome Web Store limits', () => {
  assert.ok(manifest.description.length <= 132);
  const listing = readFileSync(join(ROOT, 'store/listing.md'), 'utf8');
  const short = /## Short description[^\n]*\n([^\n]+)/.exec(listing)[1];
  assert.ok(short.length <= 132, `short description is ${short.length} chars`);
  assert.ok(existsSync(join(ROOT, 'store/privacy-policy.md')));
});
