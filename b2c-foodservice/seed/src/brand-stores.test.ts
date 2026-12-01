// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
import { describe, expect, it } from 'vitest';
import { brandStoreDrafts, SELECTION_COFFEE, SELECTION_DRINKS, STORE_COFFEE, STORE_DRINKS } from './data/brands';
import { FakeApi } from './fake-api';
import { Runner } from './lib';
import { planReset } from './reset';
import { runSeed } from './seed';

const quiet = () => undefined;
const opts = (api: FakeApi, dryRun = false) => ({ api, run: new Runner(dryRun, quiet), demoPassword: 'dummy-long-demo-password' });

describe('brand-stores step', () => {
  it('brand-stores dry run plans two Stores', async () => {
    const api = new FakeApi();
    await runSeed(opts(api, true));
    expect(api.all('stores')).toHaveLength(0);
    const run = new Runner(true, quiet);
    await runSeed({ api, run, demoPassword: 'dummy-long-demo-password' });
    expect(brandStoreDrafts.map((d) => d.key)).toEqual([STORE_COFFEE, STORE_DRINKS]);
  });

  it('creates one Store per brand holding only that brand selection', async () => {
    const api = new FakeApi();
    await runSeed(opts(api));
    const stores = api.all('stores');
    expect(stores.map((s) => s.key).sort()).toEqual([STORE_COFFEE, STORE_DRINKS]);
    const idOf = (key: string) => api.all('product-selections').find((s) => s.key === key)?.id;
    const only = (storeKey: string) => (api.all('stores').find((s) => s.key === storeKey)?.productSelections as { productSelection: { id: string }; active: boolean }[]).map((x) => [x.productSelection.id, x.active]);
    expect(only(STORE_COFFEE)).toEqual([[idOf(SELECTION_COFFEE), true]]);
    expect(only(STORE_DRINKS)).toEqual([[idOf(SELECTION_DRINKS), true]]);
  });

  it('a second run reports 0 changes', async () => {
    const api = new FakeApi();
    await runSeed(opts(api));
    const before = api.writes;
    await runSeed(opts(api));
    expect(api.writes).toBe(before);
  });

  it('repairs a Store whose selection drifted', async () => {
    const api = new FakeApi();
    await runSeed(opts(api));
    const store = api.all('stores').find((s) => s.key === STORE_DRINKS);
    expect(store).toBeDefined();
    if (store) store.productSelections = [];
    await runSeed(opts(api));
    expect((api.all('stores').find((s) => s.key === STORE_DRINKS)?.productSelections as unknown[]).length).toBe(1);
  });

  it('b2c-retail-store is never touched', async () => {
    const api = new FakeApi();
    const other = api.put('stores', { key: 'b2c-retail-store', name: { 'en-US': 'Retail' }, countries: [{ code: 'DE' }], languages: ['de-DE'] });
    await runSeed(opts(api));
    const after = api.all('stores').find((s) => s.id === other.id);
    expect(after).toMatchObject({ key: 'b2c-retail-store', version: 1, countries: [{ code: 'DE' }], languages: ['de-DE'] });
    const plan = await planReset(api);
    expect(plan.targets.filter((t) => t.kind === 'stores').map((t) => t.label)).not.toContain('stores b2c-retail-store');
  });

  it('reset lists both brand Stores for removal', async () => {
    const api = new FakeApi();
    await runSeed(opts(api));
    const plan = await planReset(api);
    expect(plan.targets.filter((t) => t.kind === 'stores').map((t) => t.label).sort()).toEqual([`stores ${STORE_COFFEE}`, `stores ${STORE_DRINKS}`]);
  });
});
