// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { typeDefs } from './schema';

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

describe('schema', () => {
  it('the exported SDL equals section 3 of the plan', () => {
    const contract = readFileSync(new URL('./schema.contract.graphql', import.meta.url), 'utf8');
    expect(norm(typeDefs)).toBe(norm(contract));
  });

  it('declares no mutation and no root field that takes a customer', () => {
    expect(typeDefs).not.toMatch(/type Mutation/);
    expect(typeDefs).not.toMatch(/customerId|customer\s*:/);
  });
});
