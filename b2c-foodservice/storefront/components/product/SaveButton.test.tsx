import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/i18n/routing', async () => (await import('@/test/shell')).routingMock());

import SaveButton from '@/components/product/SaveButton';
import { renderShell, stubFetch } from '@/test/shell';

const customer = { id: 'c1', email: 'a@example.com', firstName: 'Maya', lastName: 'O', defaultShippingAddressId: null, addresses: [] };
const PID = '3f1c2a9e-7a1b-4c53-9d0e-000000000001';

afterEach(() => vi.unstubAllGlobals());

const routes = () => ({
  '/api/shopping-lists?view=ids': () => ({ list: null }),
  '/api/auth/me': () => ({ customer }),
  '/api/shopping-lists': () => ({ list: { id: 'sl1', version: 1, items: [] } }),
});

describe('SaveButton', () => {
  it('the save button sends the SKU of the shown variant', async () => {
    const { calls } = stubFetch(routes());
    renderShell(<SaveButton productId={PID} sku="SKU-7" name="Ember" />);
    await userEvent.click(await screen.findByRole('button', { name: /Ember/ }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.init?.method === 'POST')!;
    expect(JSON.parse(String(post.init?.body))).toEqual({ productId: PID, sku: 'SKU-7' });
  });

  it('without a SKU the body is just the product id', async () => {
    const { calls } = stubFetch(routes());
    renderShell(<SaveButton productId={PID} name="Ember" />);
    await userEvent.click(await screen.findByRole('button', { name: /Ember/ }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.init?.method === 'POST')!.init?.body))).toEqual({ productId: PID });
  });
});
