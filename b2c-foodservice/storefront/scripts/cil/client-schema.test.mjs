import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildClientSchemaSdl } from './client-schema.mjs';

const root = process.cwd();
const sdl = buildClientSchemaSdl(
  readFileSync(resolve(root, 'cil/schema/core.graphql'), 'utf8'),
  readFileSync(resolve(root, 'cil/schema/malva.graphql'), 'utf8'),
);

describe('CIL client schema', () => {
  it('the client schema has no _ctId field', () => {
    expect(sdl).not.toContain('_ctId');
  });

  it('the client schema has Product.ctId from the malva SDL', () => {
    const product = /\ntype Product implements Node \{[\s\S]*?\n\}/.exec(sdl)?.[0] ?? '';
    expect(product).toMatch(/\n  ctId: ID!/);
    expect(product).toMatch(/variantRefs: \[MalvaVariantRef!\]!/);
  });

  it('the client schema keeps Query.search and Mutation.addToShoppingList', () => {
    expect(/\ntype Query \{[\s\S]*?\n  search\(/.test(sdl)).toBe(true);
    expect(/\ntype Mutation \{[\s\S]*?\n  addToShoppingList\(/.test(sdl)).toBe(true);
    expect(sdl).toContain('collectionStores(country: String!)');
  });

  it('the client schema has no federation directives or inaccessible types', () => {
    expect(sdl).not.toMatch(/@(key|shareable|inaccessible|external|requires)/);
    expect(sdl).not.toContain('InternalStandalonePrice');
  });

  it('an invalid document fails codegen', () => {
    const file = resolve(root, 'lib/cil/documents/zz-invalid-temp.graphql');
    writeFileSync(file, 'query CilInvalidTemp { viewer { thisFieldDoesNotExist } }\n');
    try {
      const r = spawnSync('npx', ['graphql-codegen', '--config', 'codegen.ts'], { cwd: root, encoding: 'utf8' });
      expect(r.status).not.toBe(0);
    } finally {
      rmSync(file, { force: true });
    }
  }, 60000);
});
