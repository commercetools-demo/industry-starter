// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const DIRS = ['app', 'lib', 'hooks', 'components', 'context'];
const UI_DIRS = ['components', 'hooks', 'context'];

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === '__fixtures__' || name === 'node_modules') continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.(test|live)\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

const files = DIRS.flatMap((d) => walk(join(ROOT, d))).map((f) => ({
  path: relative(ROOT, f).split('\\').join('/'),
  text: readFileSync(f, 'utf8'),
}));

const isUi = (p: string) => UI_DIRS.some((d) => p.startsWith(`${d}/`)) || (p.startsWith('app/') && p.endsWith('.tsx'));

describe('architecture guards', () => {
  it('Raw fetch to commercetools: no fetch call targets a commercetools host', () => {
    const offenders = files
      .filter((f) => /\bfetch\s*\(/.test(f.text) && /commercetools\.com|CTP_API_URL|CTP_AUTH_URL/.test(f.text))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('Catalogue reads use Product Search: nothing calls productProjections().search()', () => {
    const offenders = files.filter((f) => /productProjections\(\)\s*\.search\s*\(/.test(f.text)).map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('unstable_cache is called only in lib/ct/public-cache.ts', () => {
    const offenders = files
      .filter((f) => f.path !== 'lib/ct/public-cache.ts' && /unstable_cache/.test(f.text))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
    expect(files.find((f) => f.path === 'lib/ct/public-cache.ts')?.text).toMatch(/unstable_cache\(/);
  });

  it("Every lib/ct file starts with import 'server-only'", () => {
    // image-config is pure string work that client components call (Q-D-17).
    const offenders = files
      .filter((f) => f.path.startsWith('lib/ct/') && f.path !== 'lib/ct/image-config.ts')
      .filter((f) => !f.text.startsWith("import 'server-only';"))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('lib/session.ts, lib/env.ts and lib/api.ts are server-only', () => {
    for (const p of ['lib/session.ts', 'lib/env.ts', 'lib/api.ts']) {
      expect(files.find((f) => f.path === p)?.text.startsWith("import 'server-only';"), p).toBe(true);
    }
  });

  it('Components do not import from lib/ct, lib/mappers or lib/session', () => {
    const bad = /from\s+['"](?:@\/lib\/(?:ct|mappers|session)(?:\/[^'"]*)?|(?:\.\.?\/)+lib\/(?:ct|mappers|session)[^'"]*)['"]/g;
    const offenders = files
      .filter((f) => isUi(f.path))
      .filter((f) => [...f.text.matchAll(bad)].some((m) => !m[0].includes('lib/ct/image-config')))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('getLocalizedString is not used in components', () => {
    const offenders = files.filter((f) => isUi(f.path) && /getLocalizedString/.test(f.text)).map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('the guard actually sees the source tree', () => {
    expect(files.length).toBeGreaterThan(10);
    expect(files.some((f) => f.path === 'lib/ct/client.ts')).toBe(true);
  });

  it('every commercetools client masks sensitive headers, so an error that is thrown or logged never carries the bearer token', () => {
    const builders = files.filter((f) => /\.withHttpMiddleware\(/.test(f.text));
    expect(builders.length).toBeGreaterThanOrEqual(2);
    const offenders = builders.filter((f) => !/maskSensitiveHeaderData:\s*true/.test(f.text)).map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  // CIL (workstreams X): DX-10, DX-01 and the proxy rule of X0 section 3.1a.
  describe('CIL', () => {
    const cil = files.filter((f) => f.path.startsWith('lib/cil/') && !f.path.startsWith('lib/cil/__generated__/'));
    const importsOf = (text: string): string[] =>
      [...text.matchAll(/^import\s+(?!type\b)[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);

    it("no 'use client' file imports lib/cil/*, except lib/cil/money and lib/cil/enums", () => {
      const offenders = files
        .filter((f) => /^['"]use client['"]/m.test(f.text))
        .filter((f) =>
          importsOf(f.text).some((i) => /(?:^@\/|(?:\.\.?\/)+)lib\/cil\//.test(i) && !/lib\/cil\/(money|enums)$/.test(i)),
        )
        .map((f) => f.path);
      expect(offenders).toEqual([]);
    });

    it('no file outside lib/cil imports lib/cil/__generated__', () => {
      const offenders = files
        .filter((f) => !f.path.startsWith('lib/cil/'))
        .filter((f) => /lib\/cil\/__generated__/.test(f.text))
        .map((f) => f.path);
      expect(offenders).toEqual([]);
    });

    it('no .ts file under lib/cil holds a GraphQL query in a template literal (DX-10)', () => {
      const offenders = cil.filter((f) => /`\s*(query|mutation)\s/.test(f.text)).map((f) => f.path);
      expect(offenders).toEqual([]);
    });

    it('proxy-safe CIL modules import nothing server-only', () => {
      const byPath = new Map(files.map((f) => [f.path, f.text]));
      const resolveImport = (from: string, spec: string): string | null => {
        let base: string;
        if (spec.startsWith('@/')) base = spec.slice(2);
        else if (spec.startsWith('.')) base = join(from.split('/').slice(0, -1).join('/'), spec).split('\\').join('/');
        else return null;
        for (const cand of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) if (byPath.has(cand)) return cand;
        return null;
      };
      const roots = ['urls', 'identity', 'errors', 'money', 'enums', 'shopper-cookie', 'shopper-upkeep']
        .map((n) => `lib/cil/${n}.ts`)
        .filter((p) => byPath.has(p));
      expect(roots).toContain('lib/cil/urls.ts');
      const seen = new Set<string>();
      const offenders: string[] = [];
      const visit = (p: string) => {
        if (seen.has(p)) return;
        seen.add(p);
        // Comments may name the rule; only code counts.
        const text = (byPath.get(p) ?? '').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
        if (/server-only|next\/headers|@\/lib\/env['"]/.test(text)) offenders.push(p);
        for (const spec of importsOf(text)) {
          const target = resolveImport(p, spec);
          if (target) visit(target);
        }
      };
      roots.forEach(visit);
      expect(offenders).toEqual([]);
    });
  });
});
