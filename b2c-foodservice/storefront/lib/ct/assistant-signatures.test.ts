// @vitest-environment node
// X8-06: the lib/ct exports the assistant uses keep their signatures. Reads the export declarations from source, compared with a committed snapshot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const IMPORTS: [string, string[]][] = [
  ['categories', ['getCategoryBySlug', 'getCategoryTree']],
  ['cart', ['addLine', 'changeQuantity', 'getCartForSession', 'getCartView', 'removeLine', 'createCart']],
  ['orders', ['getCustomerOrderById', 'getCustomerOrderByNumber', 'listOrders']],
  ['inventory', ['getInventoryDetail']],
  ['products', ['getListingProjections']],
  ['search', ['searchProducts']],
];

function signature(src: string, name: string): string {
  const at = src.search(new RegExp(`^export (async )?function ${name}\\b`, 'm'));
  if (at < 0) return 'MISSING';
  const rest = src.slice(at);
  // up to the opening brace of the body that follows the closing parenthesis of the parameters
  let depth = 0, i = rest.indexOf('(');
  for (; i < rest.length; i++) { if (rest[i] === '(') depth++; if (rest[i] === ')' && --depth === 0) break; }
  const end = rest.indexOf('{', i);
  return rest.slice(0, end).replace(/\s+/g, ' ').trim();
}

describe('no lib/ct export used by the assistant changed signature', () => {
  it('matches the committed snapshot', async () => {
    const out: Record<string, string> = {};
    for (const [file, names] of IMPORTS) {
      const src = readFileSync(`lib/ct/${file}.ts`, 'utf8');
      for (const n of names) out[`${file}#${n}`] = signature(src, n);
    }
    await expect(JSON.stringify(out, null, 2) + '\n').toMatchFileSnapshot('./__snapshots__/assistant-signatures.json');
  });
});
