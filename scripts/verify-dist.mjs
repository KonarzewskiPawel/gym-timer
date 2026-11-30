// Post-build checks (SPEC §12): initial JS < 50 KB gzipped, relative asset URLs (sub-path
// deploys), and no forbidden APIs in what ships or in the source code.
// Usage: npm run build && node scripts/verify-dist.mjs
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

const ROOT = new URL('..', import.meta.url).pathname;
const DIST = join(ROOT, 'dist');
const SRC = join(ROOT, 'src');
const BUDGET_BYTES = 50 * 1024;

const FORBIDDEN = [
  { name: 'vibrate', re: /vibrate/i },
  { name: '<audio', re: /<audio/i },
  { name: '<video', re: /<video/i },
  { name: 'mediaSession', re: /mediaSession/i },
  { name: 'MediaMetadata', re: /MediaMetadata/ },
  { name: 'new Audio(', re: /new\s+Audio\s*\(/ },
  { name: "createElement('audio'|'video')", re: /createElement\(\s*["'`](audio|video)["'`]/ },
  { name: 'window.confirm/alert/prompt', re: /\b(window\.)?(confirm|alert|prompt)\s*\(/ },
];

const failures = [];
const files = (dir, exts) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path, exts);
    return exts.some((e) => name.endsWith(e)) ? [path] : [];
  });

// 1. Initial JS size: every script and modulepreload referenced by index.html.
const html = readFileSync(join(DIST, 'index.html'), 'utf8');
const refs = [
  ...html.matchAll(/<(?:script[^>]*\ssrc|link[^>]*rel="modulepreload"[^>]*\shref)="([^"]+)"/g),
].map((m) => m[1]);
let gzipTotal = 0;
let rawTotal = 0;
for (const ref of refs) {
  const buf = readFileSync(join(DIST, ref));
  rawTotal += buf.length;
  gzipTotal += gzipSync(buf, { level: 9 }).length;
}
const kb = (n) => `${(n / 1024).toFixed(2)} KB`;
console.log(
  `Initial JS: ${refs.join(', ')} — ${kb(rawTotal)} raw, ${kb(gzipTotal)} gzipped (budget ${kb(BUDGET_BYTES)})`,
);
if (refs.length === 0) failures.push('no script found in dist/index.html');
if (gzipTotal >= BUDGET_BYTES)
  failures.push(`initial JS ${kb(gzipTotal)} gzipped exceeds ${kb(BUDGET_BYTES)}`);
const css = files(DIST, ['.css']).map((f) => gzipSync(readFileSync(f), { level: 9 }).length);
console.log(`CSS: ${kb(css.reduce((a, b) => a + b, 0))} gzipped (fonts excluded from the budget)`);

// 2. Relative asset URLs so dist/ works from any sub-path.
for (const ref of refs) {
  if (!ref.startsWith('./')) failures.push(`asset URL is not relative: ${ref}`);
}
for (const f of files(DIST, ['.css'])) {
  for (const m of readFileSync(f, 'utf8').matchAll(/url\(([^)]+)\)/g)) {
    if (/^["']?\//.test(m[1] ?? ''))
      failures.push(`absolute url() in ${relative(ROOT, f)}: ${m[1]}`);
  }
}

// 3. Forbidden APIs: everything that ships, and the source with comments stripped
//    (the verbatim Appendix A beeper mentions "<audio>" in a comment, which is not usage).
const stripComments = (code) =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const scan = (path, text) => {
  for (const { name, re } of FORBIDDEN) {
    if (re.test(text)) failures.push(`forbidden "${name}" in ${relative(ROOT, path)}`);
  }
};
for (const f of files(DIST, ['.js', '.html', '.css'])) scan(f, readFileSync(f, 'utf8'));
for (const f of files(SRC, ['.ts', '.css', '.html']))
  scan(f, stripComments(readFileSync(f, 'utf8')));
scan(join(ROOT, 'index.html'), readFileSync(join(ROOT, 'index.html'), 'utf8'));

if (failures.length > 0) {
  console.error(`\n✖ verify-dist failed:\n  - ${failures.join('\n  - ')}`);
  process.exit(1);
}
console.log('✓ verify-dist: size budget, relative URLs and forbidden-API checks passed');
