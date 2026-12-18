import type { ErrorCode } from '@/lib/errors';

export type LocaleKey = 'en-US' | 'en-CA';

export interface Money { centAmount: number; currencyCode: string }
/** discounted = the price to pay when present; discountName only when the discount was expanded. */
export interface Price { value: Money; discounted?: Money; discountName?: string }
export interface ImageRef { url: string; width?: number; height?: number; alt?: string }

export type AttributeValue =
  | string | number | boolean
  | { key: string; label: string }
  | Array<string | number | boolean | { key: string; label: string }>;

export interface Variant {
  id: number; sku: string;
  images: ImageRef[];
  price?: Price;
  attributes: Record<string, AttributeValue>;
  availability?: { isOnStock: boolean; availableQuantity?: number };
}

export interface RatingStats {
  average: number;
  count: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export interface Product {
  id: string; key?: string; slug: string; name: string; description?: string;
  productTypeKey?: string;
  categoryIds: string[];
  masterVariant: Variant; variants: Variant[];
  attributes: Record<string, AttributeValue>;
  rating?: RatingStats;
}

/** The values of the category field `instoreVisibility` (enum on `instore-category-type`). */
export const INSTORE_VISIBILITY_VALUES = ['onlyInStore', 'onlyOnline', 'both', 'none', 'onlyBarista', 'allThree'] as const;
export type InstoreVisibility = (typeof INSTORE_VISIBILITY_VALUES)[number];

export interface Category {
  id: string; key?: string; name: string; slug: string; description?: string;
  imageUrl?: string; parentId?: string; orderHint?: string; children: Category[];
  /** Custom field `instoreVisibility` of the category type `instore-category-type`; absent when not set. */
  instoreVisibility?: InstoreVisibility;
}

export type ApiErrorBody = { error: { code: ErrorCode; message: string } };

// Workstream F: shell, stores, availability, promise figures, markets.
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
/** 'HH:mm' in the store time zone; null means closed that day. */
export type OpeningHours = Record<Weekday, { open: string; close: string } | null>;
export interface Store {
  /** Channel id and key (for example mcf-store-nyc-soho). */
  id: string; key: string;
  name: string;
  addressLine: string; city: string; postalCode: string; country: string;
  phone?: string; hours: OpeningHours; timeZone: string;
  collectionMinutes: number;
  geo?: { lat: number; lng: number };
}
export type AvailabilityState = 'in' | 'low' | 'out';
export interface StoreAvailability { storeKey: string; state: AvailabilityState; quantity: number }
export interface SkuAvailability { sku: string; ship: AvailabilityState; stores: StoreAvailability[] }
export interface PromiseFigures {
  freeShippingThreshold: Money | null; collectionMinutes: number | null; returnDays: number;
}
export interface MarketOption {
  country: string; currency: string; locale: string; label: string;
  languages: { locale: string; label: string }[];
  region: 'North America';
}

// Workstream J: auth and session.
export type RuleId = 'min_length' | 'max_length' | 'letter' | 'digit' | 'not_email';
export interface AppAddress {
  id: string; label: string | null;
  firstName: string; lastName: string;
  streetName: string; additionalStreetInfo: string | null;
  city: string; state: string | null; postalCode: string; country: string;
  phone: string | null;
  isDefaultShipping: boolean; isDefaultBilling: boolean;
}
export interface AppCustomer {
  id: string; email: string; firstName: string; lastName: string;
  defaultShippingAddressId: string | null;
  addresses: AppAddress[];
}
/** The cart as the auth routes report it after a sign-in merge (workstream I owns the full cart view). */
export interface AuthCart { id: string; lineCount: number; quantity: number }

// Workstream G: browse. Card, listing and cart core types.
export type CardBadge = 'bestseller' | 'limited-edition' | 'new' | 'subscribe';
export interface ProductSummary {
  id: string; slug: string;
  /** SKU of the default variant (cheapest in the market, tie: master). */
  sku: string;
  name: string; categoryName: string;
  imageUrl?: string; imageAlt: string;
  badge: CardBadge | null;
  /** null: no price in this market. `from` is the amount to pay; `old` the struck-through one. */
  price: { from: Money; fromIsRange: boolean; old?: Money; discountName?: string } | null;
  unit?: { money: Money; perKey: 'capsule' | '100g' };
  label?: { kind: 'intensity' | 'roast'; value: string };
  swatches?: { key: string; name: string }[];
  /** 'preset' for a preset bundle: the card opens the product page to pick one (workstream V). */
  requiredChoice: 'grind' | 'colour' | 'preset' | null;
  rating: { average: number; count: number } | null;
  /** null when no store is chosen (or the market has no stores). */
  availability: { state: AvailabilityState } | null;
  matchedSku?: string;
}

export interface FacetOption {
  value: string; label: string; count: number; selected: boolean;
  /** Colour enum key (colour facet only). */
  colour?: string;
  /** Listing URL (path without the locale, with query) that toggles this option; set by the server. */
  href?: string;
}
export interface FacetGroup {
  name: string; label: string; control: 'checkbox' | 'radio' | 'colour' | 'grid';
  options: FacetOption[]; selectedCount: number;
}

export interface CartLineSummary { id: string; sku: string; quantity: number }
/** Minimal cart for the quick add path. Workstream I replaces it with the full cart type but keeps these fields. */
export interface CartSummary { id: string; version: number; count: number; lines: CartLineSummary[] }

// Workstream H: product detail view model (see lib/mappers/product-detail.ts).
export type ProductShape = 'pods' | 'coffee' | 'machine' | 'accessory' | 'gift' | 'drink' | 'presetBundle' | 'readyDrink';
/** A modifier a ready-made coffee can take (a `coffee-modifiers` product listed by the drink's modifiers configuration). */
export interface ModifierOption { id: string; name: string }
/** A coffee pod flavor a ready-made coffee can be made with (a product of the configuration's flavor category). */
export interface FlavorOption { id: string; name: string; description: string; /** Roast intensity (the product's `intensity` attribute), when it has one. */ intensity?: number }
export type VariantAttrValue = string | number | boolean;
export interface PriceTier { minimumQuantity: number; value: Money }
export interface VariantPrice { value: Money; discounted?: Money; discountName?: string; tiers: PriceTier[] }
export interface VariantStock {
  /** Online warehouse (the entry without a supply channel). */
  online: number;
  restockableInDays?: number;
  expectedDelivery?: string;
  minQty?: number;
  maxQty?: number;
  /** Quantity per store channel id. */
  stores: Record<string, number>;
}
/** Inventory read for one SKU (lib/ct/inventory.ts#getInventoryDetail). */
export type InventoryDetail = VariantStock;
export interface VariantView {
  sku: string; id: number;
  /** Enum key, number or boolean values only (sets are facts, not variant attributes). */
  attrs: Record<string, VariantAttrValue>;
  attrLabels: Record<string, string>;
  /** null: no selected price, or the amount is 0. */
  price: VariantPrice | null;
  /** Recurrence prices of the shopper's currency and country. */
  recurring: { policyId: string; value: Money }[];
  images: ImageRef[];
  stock: VariantStock;
  unit?: { money: Money; perKey: 'capsule' | '100g' };
}
export type SelectorRenderer = 'pill' | 'colour';
export interface SelectorDef {
  attr: string;
  renderer: SelectorRenderer;
  required: boolean;
  options: { value: string; label: string }[];
}
export interface ProductDetail {
  id: string; slug: string; name: string; categoryName: string;
  breadcrumb: { id: string; name: string; slug: string }[];
  tagline: string; description?: string;
  shape: ProductShape;
  badge: CardBadge | null;
  subscribable: boolean;
  rating: RatingStats | null;
  variants: VariantView[];
  defaultSku: string;
  selectors: SelectorDef[];
  facts: {
    intensity?: number; roast?: string; roastKey?: string; origin?: string; notes: string[];
    /** Specification rows; the page maps `key` to `pdp.spec.<key>`. */
    specs: { key: string; value: string }[];
  };
  systemKey?: string;
  metaTitle?: string; metaDescription?: string;
}
export interface RecurrencePolicyView {
  id: string; key: string; name: string;
  schedule: { unit: 'Weeks' | 'Months' | 'Days'; value: number };
}

/** What the product page needs for one SKU and locale (built by lib/pdp/load.ts). Plain data, safe to pass to client components. */
export interface ProductPageData {
  product: ProductDetail;
  /** Category slugs of the two pod systems, for the compatibility guide links. */
  guideLinks: { original?: string; vertuo?: string };
  /** Recurrence policies (empty when the product is not subscribable or the read failed: the Subscribe card is hidden). */
  policies: RecurrencePolicyView[];
  /** The inventory read failed: the page says stock could not be checked and disables the add button. */
  inventoryFailed: boolean;
  freeShippingThreshold: Money | null;
  returnDays: number;
  /** Collection in store is offered in this market (US only, D-035) and by the product's brand (not Malva Drinks). */
  collection: boolean;
  /** The brand whose URL the page is served under; absent means Malva Coffee. */
  brand?: 'malva-coffee' | 'malva-drinks';
  country: string;
  currency: string;
  /** Workstream V: the preset bundle view for a bundle SKU (null when it cannot be read); absent for other shapes. */
  bundle?: BundleView | null;
  /** Ready-made coffee: the modifiers the shopper can pick (any number); null when the configuration cannot be read. Absent for other shapes. */
  modifiers?: ModifierOption[] | null;
  /** Ready-made coffee: the flavor add-ins the shopper can pick (any number, optional); null when they cannot be read. Absent for other shapes. */
  addIns?: ModifierOption[] | null;
  /** Ready-made coffee in the In-store companion: the pod flavors the shopper picks from (one); null when they cannot be read. Absent otherwise. */
  flavors?: FlavorOption[] | null;
}

// Workstream M: reviews and ratings (no moderation, D-037: every review is published on creation).
export type ReviewSort = 'newest' | 'highest' | 'lowest';
export interface ReviewView {
  id: string; rating: 1 | 2 | 3 | 4 | 5; title: string | null; text: string | null; authorName: string;
  createdAt: string; locale: string | null; verifiedPurchase: boolean;
}
export interface MyReviewView extends ReviewView {
  version: number;
  product: { id: string; name: string; slug: string; sku: string | null; imageUrl: string | null } | null;
}
export interface ReviewPage { reviews: ReviewView[]; total: number; page: number; pageSize: 5; hasMore: boolean }
/** GET /api/reviews?productId=... answer: the page plus the signed-in customer's own review id for this product. */
export interface ReviewPageResponse extends ReviewPage { mine: { id: string } | null }
export interface ReviewInput { rating: number; title?: string; text?: string }

// Workstream I: the full cart view (what the drawer, the cart page and checkout read). `Cart` keeps every field of `CartSummary`.
export type Fulfilment = 'collect' | 'delivery' | 'subscribe';
/** `collect:<storeKey>`, `delivery` or `subscribe`. The only definition of a fulfilment group is `groupKeyOf` (lib/cart/plan.ts). */
export type GroupKey = `collect:${string}` | 'delivery' | 'subscribe';
export type LineNoticeKind = 'price-updated' | 'out-of-stock' | 'collect-unavailable' | 'quantity-exceeds-stock';
export interface LineNotice {
  kind: LineNoticeKind;
  /** price-updated: the unit price before the change. */
  previous?: Money;
  /** quantity-exceeds-stock: how many can be bought. */
  available?: number;
}
export interface CartLineStore {
  key: string; id: string; name: string; addressLine: string; city: string; collectionMinutes: number;
}
export interface CartLine {
  id: string; sku: string; productId: string; slug: string; name: string;
  imageUrl?: string; imageAlt: string;
  /** "Intensity 8 · 10 capsules", "250 g · Whole bean". */
  variantSummary: string;
  quantity: number;
  unitPrice: Money; oldUnitPrice?: Money;
  /** The engine's line total, verbatim. */
  total: Money;
  /**
   * Cart discounts the engine applied to this line (unit price x quantity minus the line total), when any. A discount on the
   * cart's total price (such as WELCOME10) is not split per line by the engine, so it never shows here; see `Cart.discount`.
   */
  discount?: Money;
  fulfilment: Fulfilment;
  /** The brand of the line (custom field `brand`; a line without it is Malva Coffee). The cart UI groups lines by it. */
  brand: 'malva-coffee' | 'malva-drinks';
  groupKey: GroupKey;
  store?: CartLineStore;
  recurrence?: { policyId: string; schedule: { unit: 'Weeks' | 'Months' | 'Days'; value: number } };
  /** For ship lines: stock at the session's chosen store, to enable the Collect chip. */
  collectAtSessionStore?: { storeKey: string; storeName: string; state: AvailabilityState } | null;
  notices: LineNotice[];
  maxQuantity: number;
  /** Product shape ('pods', 'machine', ...) and capsule system, for the companion nudge. */
  shape?: ProductShape;
  systemKey?: string;
  /** Ready-made coffee: the names of the modifiers on the line (also appended to `variantSummary`). */
  modifiers?: string[];
  /** Set on a preset bundle's parent line; child lines are not in `lines` (workstream V, D8). */
  bundle?: {
    presetName: string;
    discountPercent: number;
    wasUnitPrice?: Money;
    items: { sku: string; name: string; imageUrl?: string; role: 'machine' | 'item' }[];
  };
}
export interface CartGroup { key: GroupKey; kind: Fulfilment; store?: CartLineStore; lineIds: string[] }
export type CodeState =
  | 'MatchesCart' | 'NotActive' | 'DoesNotMatchCart' | 'MaxApplicationReached' | 'ApplicationStoppedByPreviousDiscount' | 'NotValid';
export interface AppliedCode {
  id: string; code: string; name?: string; state: CodeState; reasonKey?: string;
  /** What the code takes off (its cart discounts on lines, shipping and the cart total), when it applies and saves something. */
  saving?: Money;
}
export type CartBlocker = 'empty' | 'below-minimum' | 'out-of-stock' | 'collect-unavailable' | 'price-unavailable';
export interface CartNudge { sku: string; name: string; price: Money; machineName: string }
export interface Cart {
  id: string; version: number; currency: string; country: string; shippingMode: 'Single' | 'Multiple';
  /** Units (totalLineItemQuantity). */
  count: number;
  lines: CartLine[]; groups: CartGroup[];
  /** Display sum of the engine's line totals (not a decision input). */
  subtotal: Money;
  /** The subtotal before any cart discount (line list prices x quantity), for display: listSubtotal - discount + shipping + tax = total. */
  listSubtotal: Money;
  /** Positive amount saved (line discounts plus the discount on the cart's total price), null when none. */
  discount: Money | null;
  shipping: { amount: Money; isFree: boolean } | null;
  tax: { amount: Money; included: boolean } | null;
  /** The engine total (taxedPrice.totalGross when present, else totalPrice). */
  total: Money;
  codes: AppliedCode[];
  freeShipping: { threshold: Money | null; remaining: Money | null; reached: boolean };
  minimumOrder: { value: Money | null; shortfall: Money | null };
  canCheckout: boolean; blockers: CartBlocker[];
  nudge: CartNudge | null;
}
export interface DroppedLine { sku: string; name: string; reason: 'no-price' | 'unknown' }

// Workstream K: checkout and confirmation. The Review stage reads the cart view (`Cart`, workstream I) and adds what checkout needs.
export type MixedStrategy = 'complete-multiple' | 'complete-per-group' | 'payment-only-for-collect';
export type CheckoutStage = 'review' | 'pay';
export type CheckoutIssueCode = 'line_unavailable' | 'collect_out_of_stock' | 'collect_not_available' | 'price_changed' | 'currency_mismatch';
export interface CheckoutIssue { code: CheckoutIssueCode; lineId: string }
export type DiscountCodeState = 'applied' | 'not_applicable' | 'pending';
export interface DiscountCodeView { code: string; label: string | null; state: DiscountCodeState; reason: string | null; savingCents: number | null }
export interface SummaryView {
  currency: string;
  /** Before cart-level discounts. */
  subtotalCents: number; discountCents: number;
  /** null: no shipping method yet ("Calculated in secure checkout"). */
  shippingCents: number | null; shippingFree: boolean;
  /** null: the engine has no taxed price yet. */
  taxCents: number | null; totalCents: number; version: number;
}
export interface CheckoutPickup {
  storeKey: string; storeName: string; address: string; hoursToday: string | null; phone: string | null;
  readyMinutes: number | null; pickupName: string | null;
}
/** One payment: one fulfilment cluster (complete-per-group pays each collect store, then delivery plus subscription). */
export interface CheckoutPayment { part: number; clusterKey: GroupKey; label: string | null; totalCents: number }
export interface CheckoutState {
  cartId: string; version: number;
  strategy: MixedStrategy;
  /** The bag as the cart page shows it: every line carries its `groupKey`; the UI renders lines only inside their cluster. */
  cart: Cart;
  pickup: CheckoutPickup | null;
  deliveryNote: { freeAboveCents: number | null; days: string | null } | null;
  codes: DiscountCodeView[];
  summary: SummaryView;
  issues: CheckoutIssue[];
  /** Set once the pay stage is prepared (pickup saved): the payments to make, in order. */
  payments: CheckoutPayment[] | null;
}
/** The four seeded collection states (`mcf-order-*` without the prefix). */
export type OrderState = 'ordered' | 'preparing' | 'ready-for-collection' | 'collected';
/** The one status the account shows, combining the collection state and the shipment state (`lib/account/order-status.ts`). */
export type OrderStatusKind = 'ordered' | 'preparing' | 'ready' | 'shipped' | 'completed' | 'cancelled';
export type OrderFilter = 'all' | 'in-progress' | 'ready' | 'completed';
export interface OrderLineView {
  id: string; sku: string; name: string; variantSummary: string; quantity: number; imageUrl: string | null;
  fulfilment: Fulfilment; storeKey: string | null; storeName: string | null; recurrence: RecurrencePolicyView['schedule'] | null;
  /** The brand of the line (custom field `brand`); absent means Malva Coffee. The mapper always sets it. */
  brand?: 'malva-coffee' | 'malva-drinks';
  /** Price of one unit (discounted when it is). */
  unitCents: number;
  /** Total of the line (all units, after discounts). */
  priceCents: number;
  /** Workstream V: a preset bundle row with its parts (the parts are not rows of their own). */
  bundle?: { presetName: string; discountPercent: number; items: { sku: string; name: string; imageUrl?: string; role: 'machine' | 'item' }[] };
}
export interface OrderDelivery {
  id: string; createdAt: string; carrier: string | null; trackingId: string | null; trackingUrl: string | null;
  items: { lineId: string; name: string; quantity: number }[];
}
export type ReturnShipmentState = 'Advised' | 'Returned' | 'BackInStock' | 'Unusable';
export type ReturnPaymentState = 'NonRefundable' | 'Initial' | 'Refunded' | 'NotRefunded';
export interface OrderReturnItem {
  id: string; lineId: string; name: string; quantity: number; reason: string | null;
  shipmentState: ReturnShipmentState; paymentState: ReturnPaymentState;
}
export interface OrderReturn { id: string; createdAt: string; trackingId: string | null; items: OrderReturnItem[] }
/** The one order model: the confirmation page, the account list and the account detail all read this (workstreams K and L). */
export interface OrderView {
  id: string; orderNumber: string; createdAt: string; email: string | null; locale: string; currency: string; customerId: string | null;
  /** `orderType` custom field (workstream R, D-042); absent on orders that never had one. */
  orderType?: 'in-store-purchase' | 'online' | null;
  /** In-store order (D-062): who it is for and how to reach them, from the order's shipping address. Absent on other orders. */
  buyer?: { name: string | null; phone: string | null };
  state: OrderState | null; paymentState: string | null; shipmentState: string | null;
  status: OrderStatusKind;
  /** Derived from the lines: some line is collected / some line is shipped or subscribed. */
  hasCollect: boolean; hasShip: boolean;
  lines: OrderLineView[];
  collect: {
    storeKey: string; storeName: string; address: string; hours: string | null; phone: string | null; readyMinutes: number | null;
    pickupName: string | null; lat: number | null; lng: number | null;
  }[];
  ship: {
    methodName: string; estimate: string | null; address: string;
    recipient: { name: string; line: string; city: string; state: string | null; postalCode: string; country: string } | null;
  } | null;
  /** Parcels with tracking, from the order's shipping info (single or multiple shipping). */
  deliveries: OrderDelivery[];
  subscriptions: { lineId: string; schedule: RecurrencePolicyView['schedule'] }[];
  totals: { subtotalCents: number; discountCents: number; shippingCents: number; taxCents: number; totalCents: number };
  /** Other orders of the same purchase (complete-per-group), by the shared base number. */
  linked: { id: string; orderNumber: string }[];
  returns: OrderReturn[];
  canReturn: boolean; returnWindowEndsAt: string | null;
  /** Units of each line that can still be returned (line id to quantity). */
  returnable: Record<string, number>;
}
export interface AccountSummary { openOrders: number | null; readyForCollection: number | null; savedItems: number | null }
export type ReorderSkipReason = 'unavailable' | 'out_of_stock' | 'not_found' | 'price_missing';
export interface ReorderResult {
  added: { sku: string; name: string; quantity: number; fulfilment: Fulfilment }[];
  skipped: { sku: string; name: string; reason: ReorderSkipReason }[];
  cart: CartSummary;
}
/** `product` is the card (price in the shopper's market) or null when the product is gone or unpublished; `name` is the list's own copy. */
export interface SavedItem { productId: string; variantId: number | null; lineItemId: string; addedAt: string; name: string; product: ProductSummary | null }
export interface SavedSkipped { productId: string; name: string; reason: ReorderSkipReason }
export interface SavedAddAllResult { added: ReorderResult['added']; skipped: SavedSkipped[]; cart: CartSummary }
export interface SavedList { id: string; version: number; items: SavedItem[] }
export interface AddressInput {
  label?: string; firstName: string; lastName: string; streetName: string; additionalStreetInfo?: string;
  city: string; state?: string; postalCode: string; country: string; phone?: string;
}
export interface AccountProfile {
  firstName: string; lastName: string; email: string; phone: string | null; defaultShippingAddressId: string | null;
}
export interface PaymentMethodView { id: string; version: number; label: string; method: string; isDefault: boolean }

// ---------------------------------------------------------------- workstream N: subscriptions

export type SubscriptionState = 'active' | 'paused' | 'canceled' | 'expired' | 'failed';

export interface SubscriptionLine {
  lineId: string;
  sku: string;
  productId: string;
  slug: string | null;
  name: string;
  /** "50 capsules", "250 g, Filter"; empty when the line carries no readable attribute. */
  variantLabel: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: Money;
  totalPrice: Money;
}

/** One recurring order of the signed-in customer (a group of subscribe lines that share a schedule). */
export interface Subscription {
  id: string;
  version: number;
  state: SubscriptionState;
  /** Derived from the lines' `recurrenceInfo`; the recurring-orders API speaks policy ids, the add-to-bag API speaks keys. */
  policyId: string | null;
  /** Null when the schedule cannot be expressed (day of month). */
  schedule: RecurrencePolicyView['schedule'] | null;
  nextOrderDate: string | null;
  lastOrderDate: string | null;
  startedAt: string;
  /** `max(0, totalToSkip - skipped)`, 0 without a skip configuration. */
  pendingSkips: number;
  priceSelectionMode: 'fixed' | 'dynamic' | null;
  lines: SubscriptionLine[];
  total: Money;
  originOrderId: string | null;
  originOrderNumber: string | null;
}

/** An order with subscribe lines for which no recurring order was found (yet). */
export interface PendingSubscription {
  orderId: string;
  orderNumber: string | null;
  placedAt: string;
  lines: Array<{ name: string; quantity: number; policyId: string }>;
}

export type SubscriptionAction =
  | { action: 'pause' }
  | { action: 'resume' }
  | { action: 'cancel' }
  | { action: 'skip' }
  | { action: 'setInterval'; recurrencePolicyId: string };

export interface SubscriptionsResponse { subscriptions: Subscription[]; pending: PendingSubscription[] }

// Workstream R: In-store companion. What the scanner dialog shows for one scanned SKU (lib/mappers/scan-product.ts).
export interface ScanProduct {
  sku: string;
  productId: string;
  slug: string;
  name: string;
  /** Clean image URL of the variant (no sizing); null when the variant has none. */
  imageUrl: string | null;
  /** One line of variant attributes, for example "Intensity 8 · 10 capsules"; empty when the product has none. */
  variant: string;
  /** null: no price in this market (the add button is disabled). */
  price: { amount: Money; old?: Money } | null;
  /** Online (warehouse) stock, the figure the bag checks (D-044). `quantity` is a count, not shown above the low-stock threshold. */
  availability: { state: AvailabilityState; quantity: number };
  /** The stock read failed: never claim stock. */
  inventoryFailed: boolean;
  /** Smallest and largest quantity the stepper offers (inventory cart limits and stock). */
  minQuantity: number;
  maxQuantity: number;
  /** Path of the product page without the locale: `/p/<slug>/<sku>`. */
  href: string;
}

// Workstream V: preset bundles (plan `plans/workstreams/V-preset-bundles.md`, D5 and D8).
export type BundleRole = 'machine' | 'item';
export interface BundleComponentView {
  productId: string; sku: string; name: string; slug: string;
  imageUrl?: string; imageAlt: string; role: BundleRole;
  unitPrice: Money | null; inStock: boolean;
}
/** One machine variant the shopper may pick (D-059), with the preset's totals for that choice. */
export interface BundleMachineOption {
  sku: string; label: string; imageUrl?: string; imageAlt: string; inStock: boolean;
  was: Money | null; price: Money | null; save: Money | null;
}
export interface BundlePresetView {
  index: number; name: string; discountPercent: number;
  /** The machine (the first option's variant) and the pods, as the default choice. */
  components: BundleComponentView[];
  machines: BundleMachineOption[];
  was: Money | null; price: Money | null; save: Money | null;
  available: boolean; unavailableReason?: 'no-price' | 'out-of-stock';
}
export interface BundleView { productId: string; sku: string; presets: BundlePresetView[] }
