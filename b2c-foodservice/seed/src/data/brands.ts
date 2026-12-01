// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
import type { ChannelDraft, ProductSelectionDraft, StoreDraft } from '@commercetools/platform-sdk';
import { ls } from './base';

/** One product selection per brand (mode Individual): Product Search is filtered by it in the storefront. */
export const SELECTION_COFFEE = 'mcf-selection-malva-coffee';
export const SELECTION_DRINKS = 'mcf-selection-malva-drinks';

/**
 * Inventory (supply) channel of Malva Drinks. The key has no `mcf-store-` prefix, so the storefront's store mapper never
 * shows it as a collection store. Drinks stock lives only on this channel (no online entry).
 */
export const CHANNEL_DRINKS = 'mcf-channel-malva-drinks';

export const selectionDrafts: ProductSelectionDraft[] = [
  { key: SELECTION_COFFEE, name: ls('Malva Coffee'), mode: 'Individual' },
  { key: SELECTION_DRINKS, name: ls('Malva Drinks'), mode: 'Individual' },
];

export const drinksChannelDraft = (): ChannelDraft => ({
  key: CHANNEL_DRINKS, roles: ['InventorySupply'], name: ls('Malva Drinks warehouse'), description: ls('Inventory of Malva Drinks (delivery only)'),
});

/**
 * One commercetools Store per brand (X2 D1). CIL scopes a catalog session to a Store, and the Store's only product selection
 * is the brand's, so the catalog of a session is exactly that brand's. Never touch another Store of the project.
 */
export const STORE_COFFEE = 'mcf-brand-malva-coffee';
export const STORE_DRINKS = 'mcf-brand-malva-drinks';

export const brandStoreDrafts: StoreDraft[] = [
  { key: STORE_COFFEE, name: ls('Malva Coffee'), languages: ['en-US', 'en-CA'], countries: [{ code: 'US' }, { code: 'CA' }], productSelections: [{ productSelection: { typeId: 'product-selection', key: SELECTION_COFFEE }, active: true }] },
  { key: STORE_DRINKS, name: ls('Malva Drinks'), languages: ['en-US', 'en-CA'], countries: [{ code: 'US' }, { code: 'CA' }], productSelections: [{ productSelection: { typeId: 'product-selection', key: SELECTION_DRINKS }, active: true }] },
];
