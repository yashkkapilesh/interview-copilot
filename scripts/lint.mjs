#!/usr/bin/env node
// @ts-check
/**
 * Zero-dependency linter for this repo:
 *  - syntax-checks every .js/.mjs file with `node --check`
 *  - bans dangerous patterns in shipped code (dynamic code execution, HTML
 *    string injection into the DOM, plain-http URLs, remote scripts)
 *  - checks HTML pages have no inline scripts or inline event handlers
 *  - validates the manifest: minimal permissions, strict CSP, files exist,
 *    optional host permissions match the provider registry
 *  - basic hygiene: final newline, no tabs, no trailing whitespace in JS
 * Run: npm run lint
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allProviderHosts } from '../src/lib/providers/registry.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SELF = 'scripts/lint.mjs';
/** @type {string[]} */
const problems = [];

/** @param {string} dir */
function walk(dir) {
  /** @type {string[]} */
  const out = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    if (name.startsWith('.') || name === 'node_modules' || name === 'dist') continue;
    const p = join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...walk(p));
    else out.push(p.split(sep).join('/'));
  }
  return out;
}

const all = walk('.').map((p) => p.replace(/^\.\//, ''));
const code = all.filter((f) => /\.(m?js)$/.test(f));
const shipped = code.filter((f) => /^(src|bin|scripts)\//.test(f) && f !== SELF);

// Built from fragments so this file does not flag itself.
const BANNED = [
  { re: new RegExp('\\bev' + 'al\\s*\\('), why: 'dynamic code execution' },
  { re: new RegExp('new\\s+Func' + 'tion\\s*\\('), why: 'dynamic code execution' },
  { re: new RegExp('\\.inner' + 'HTML\\b'), why: 'HTML string injection (use textContent / DOM nodes)' },
  { re: new RegExp('\\.outer' + 'HTML\\s*='), why: 'HTML string injection' },
  { re: new RegExp('insertAdjacent' + 'HTML'), why: 'HTML string injection' },
  { re: new RegExp('document\\.wr' + 'ite'), why: 'document.write' },
  { re: new RegExp('set(?:Timeout|Interval)\\s*\\(\\s*[\'"`]'), why: 'string timer (dynamic code)' },
  { re: new RegExp('ht' + 'tp://(?!www\\.w3\\.org/)'), why: 'plain-http URL' },
];

for (const f of code) {
  try {
    execFileSync(process.execPath, ['--check', join(ROOT, f)], { stdio: 'pipe' });
  } catch (e) {
    problems.push(`${f}: syntax error\n${String(/** @type {any} */ (e).stderr || e)}`);
  }
  const text = readFileSync(join(ROOT, f), 'utf8');
  if (!text.endsWith('\n')) problems.push(`${f}: missing final newline`);
  text.split('\n').forEach((line, i) => {
    if (/\t/.test(line)) problems.push(`${f}:${i + 1}: tab character`);
    if (/\s+$/.test(line)) problems.push(`${f}:${i + 1}: trailing whitespace`);
  });
  if (shipped.includes(f)) {
    text.split('\n').forEach((line, i) => {
      for (const b of BANNED) if (b.re.test(line)) problems.push(`${f}:${i + 1}: ${b.why}`);
    });
  }
}

for (const f of all.filter((x) => x.startsWith('src/') && x.endsWith('.html'))) {
  const html = readFileSync(join(ROOT, f), 'utf8');
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/\bsrc=/.test(m[1]) || m[2].trim()) problems.push(`${f}: inline <script> (CSP forbids it)`);
    if (/src=["']?(?:https?:)?\/\//i.test(m[1])) problems.push(`${f}: remote script`);
  }
  if (/\son[a-z]+\s*=/i.test(html)) problems.push(`${f}: inline event handler attribute`);
  if (/\sstyle\s*=/i.test(html)) problems.push(`${f}: inline style attribute (CSP style-src 'self')`);
  if (/<link[^>]+href=["']?(?:https?:)?\/\//i.test(html)) problems.push(`${f}: remote stylesheet`);
}

// Manifest checks.
const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));
const ALLOWED_PERMS = ['sidePanel', 'tabCapture', 'offscreen', 'storage', 'activeTab'];
if (manifest.manifest_version !== 3) problems.push('manifest: must be Manifest V3');
for (const p of manifest.permissions || []) if (!ALLOWED_PERMS.includes(p)) problems.push(`manifest: unexpected permission "${p}"`);
if (manifest.host_permissions?.length) problems.push('manifest: host_permissions must be empty (use optional_host_permissions)');
if (manifest.content_scripts?.length) problems.push('manifest: no content scripts expected');
const optional = [...(manifest.optional_host_permissions || [])].sort();
if (JSON.stringify(optional) !== JSON.stringify(allProviderHosts())) problems.push(`manifest: optional_host_permissions ${optional} != provider hosts ${allProviderHosts()}`);
const csp = manifest.content_security_policy?.extension_pages || '';
if (!/script-src 'self'(;|$)/.test(csp)) problems.push('manifest: CSP script-src must be exactly \'self\'');
if (/unsafe-(eval|inline)|\bhttp:|\*/.test(csp)) problems.push('manifest: CSP must not allow unsafe-*, http: or wildcards');
if (!/object-src 'none'/.test(csp)) problems.push("manifest: CSP needs object-src 'none'");
const referenced = [
  manifest.background?.service_worker,
  manifest.side_panel?.default_path,
  manifest.options_page,
  ...Object.values(manifest.icons || {}),
  ...Object.values(manifest.action?.default_icon || {}),
].filter(Boolean);
for (const f of referenced) if (!existsSync(join(ROOT, String(f)))) problems.push(`manifest: missing file ${f}`);
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
if (pkg.version !== manifest.version) problems.push('manifest/package.json version mismatch');
if (pkg.dependencies && Object.keys(pkg.dependencies).length) problems.push('package.json: runtime dependencies are not allowed');

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\nlint: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`lint: ok (${code.length} JS files, manifest and HTML checked)`);
