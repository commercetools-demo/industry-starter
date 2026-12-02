// X8: which exported functions of lib/ct/*.ts are still called, and by whom. Read-only; deletes nothing.
// Usage: node scripts/cil/ct-usage.mjs > ../plans/evidence/X8/ct-usage.txt
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const walk = (d, out = []) => { for (const f of readdirSync(d)) { if (['node_modules', '.next', '__generated__'].includes(f)) continue; const p = join(d, f); statSync(p).isDirectory() ? walk(p, out) : /\.(ts|tsx|mjs)$/.test(f) && out.push(p); } return out; };
const files = walk('.').map((p) => ['./' + p, readFileSync(p, 'utf8')]);
const OTHER = /^(\.\/lib\/agent|\.\/lib\/ct\/assistant|\.\/app\/api\/assistant|\.\/lib\/instore|\.\/app\/api\/instore|\.\/lib\/bundles|\.\/lib\/presets)/;
for (const [path, src] of files.filter(([p]) => /^\.\/lib\/ct\/[^/]+\.ts$/.test(p) && !/\.test\.ts$/.test(p))) {
  const names = [...src.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1]);
  for (const n of names) {
    const re = new RegExp(`\\b${n}\\b`);
    const users = files.filter(([p, s]) => p !== path && !/\.test\.tsx?$/.test(p) && !p.startsWith('./scripts') && re.test(s)).map(([p]) => p);
    const route = users.filter((p) => !p.startsWith('./lib/ct/') && !OTHER.test(p));
    const other = users.filter((p) => OTHER.test(p));
    const kind = users.length === 0 ? 'unused' : route.length === 0 && other.length === 0 ? 'internal only (lib/ct)' : other.length && route.length === 0 ? 'kept: other consumer' : 'used';
    console.log(`${kind.padEnd(24)} ${path.slice(2)}#${n}  by ${users.length}${other.length ? ` (other: ${other.map((x) => x.split('/').slice(1, 3).join('/')).join(', ')})` : ''}`);
  }
}
