// Pure modules (a line says "// Pure", wherever it sits) may import only other pure modules and no I/O.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const IO = /^(node:)?(fs|fs\/promises|child_process|os|net|http|https|dgram|dns|worker_threads|readline)$|^ws$/;

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : sources(p);
    return /\.mjs$/.test(e.name) && !/\.test\.mjs$/.test(e.name) ? [p] : [];
  });
}
const importsOf = text => [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(m => m[1]);

test('pure modules import no I/O module and only pure modules', () => {
  const files = sources(ROOT);
  const pure = new Set(files.filter(f => /^\/\/ Pure\b/m.test(fs.readFileSync(f, 'utf8'))));
  assert.ok(pure.size >= 3, 'found the pure modules');
  const bad = [];
  for (const f of pure) {
    for (const spec of importsOf(fs.readFileSync(f, 'utf8'))) {
      const dep = spec.startsWith('.') ? path.resolve(path.dirname(f), spec) : null;
      if (IO.test(spec) || (dep && !pure.has(dep))) bad.push(`${path.relative(ROOT, f)} imports ${spec}`);
    }
  }
  assert.deepEqual(bad, []);
});
