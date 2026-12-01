import { describe, expect, it } from 'vitest';
import { fixtureKey } from './fixture-key.mjs';

const base = { operationName: 'CilViewer', variables: { a: 1, b: { x: 1, y: 2 } }, scope: 'all', identity: 'anonymous' };

describe('fixtureKey', () => {
  it('the same variables in another key order give the same key', () => {
    expect(fixtureKey({ ...base, variables: { b: { y: 2, x: 1 }, a: 1 } })).toBe(fixtureKey(base));
  });
  it('scope and identity change the key', () => {
    expect(fixtureKey({ ...base, scope: 'malva-coffee' })).not.toBe(fixtureKey(base));
    expect(fixtureKey({ ...base, identity: 'customer' })).not.toBe(fixtureKey(base));
  });
  it('the key starts with the operation name and a 10 character hash', () => {
    expect(fixtureKey(base)).toMatch(/^CilViewer\/[0-9a-f]{10}$/);
  });
});
