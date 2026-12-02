<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Malva Coffee rules

Online-only coffee store for the US (`en-US`, USD) and Canada (`en-CA`, CAD). Stack: Next.js 16, React 19, Tailwind v4, next-intl 4, commercetools SDK 8 and ts-client 4.

## Commands

- `npm run dev` starts the app on port 3000.
- `npm run check` runs lint, typecheck and tests (including the version gate and the secret checks). It must pass before every commit.
- `npm run build` must pass before the last task of a workstream. `npm run verify:build` also scans the client bundle for secret values.
- `npm run predeploy` fails while `app/api/health/route.ts` exists.

## Architecture (the BFF chain)

Component, then SWR hook (`hooks/`), then Route Handler (`app/api/...`), then `lib/ct/<namespace>.ts`, then commercetools. A browser never talks to commercetools.

A new commercetools resource adds exactly six files and changes nothing else in the tree:

1. `lib/ct/<namespace>.ts` (server-only calls)
2. `lib/mappers/<namespace>.ts` (SDK type to app type)
3. a type in `lib/types.ts`
4. a Route Handler in `app/api/<namespace>/route.ts`
5. a SWR hook in `hooks/`
6. a cache key in `lib/cache-keys.ts`

## Lint rules that enforce this

- No `lib/ct/*`, `lib/session` or `@commercetools/*` import from a `'use client'` file (the BFF boundary).
- No `@commercetools/*` import outside `lib/ct` and `lib/mappers`; `new ClientBuilder()` only in `lib/ct/client.ts`.
- Locale-aware navigation comes from `@/i18n/routing` (`Link`, `redirect`, `useRouter`, `usePathname`). Never import `next/link`, or `redirect`, `useRouter`, `usePathname` from `next/navigation`, in locale UI (`notFound` is allowed).
- No `any`. No raw hex colours or Tailwind arbitrary hex values in components; use design tokens, no raw fonts.

## Rules

- Version gates: next 16.x (never 15), next-intl 4, platform-sdk 8, ts-client 4, Node 22.
- Use Product Search only (`products().search()`), never `productProjections().search()`.
- Server modules start with `import 'server-only'`.
- Secrets live only in git-ignored `storefront/.env.local`. `.env.example` has names only. Never read credentials from the home directory, never use `NEXT_PUBLIC_` for a secret.
- Strings come from `messages/<locale>.json` through `useTranslations`; both catalogues have identical keys. Markets come from `COUNTRY_CONFIG` in `lib/utils.ts`; the market cookie is `malva-locale`.
- Money is integer minor units, formatted with `formatMoney`.
- Anything only the owner can do or test goes into `plans/TODO-MANUAL-TESTING.md`. Questions go into `plans/QUESTIONS.md` with the default you built to.
- Load the matching `commercetools-*` skill before any commercetools task; do not guess endpoints or update actions.

## Server core API (workstream D)

Import these; do not rewrite them.

- `lib/types.ts`: `Money`, `Price`, `ImageRef`, `AttributeValue`, `Variant`, `RatingStats`, `Product`, `Category`, `LocaleKey`, `ApiErrorBody`. Append, never rename.
- `lib/utils.ts`: `formatMoney(centAmount, currency, locale)`, `roundRating`, `getLocalizedString` (server side only, never in components), `isLocaleKey`, `marketForLocale`, `marketForCountry`, `COUNTRY_CONFIG` (each market has `collection`: true for US, false for Canada).
- `lib/errors.ts`: `AppError`, `ErrorCode`, `SAFE_MESSAGES`, `toAppError`, `errorResponse`. The body is always `{error:{code,message}}`; the UI maps `code` to `errors.<code>`.
- `lib/api.ts`: `handle(route, fn)` wraps every Route Handler; `requireCustomer()` throws 401; `jsonError(code, status)`.
- `lib/session.ts` (server-only): `getSession`, `getMarket`, `createSessionToken`, `verifySessionToken`, `setSessionCookie`, `clearSessionCookie`, `setMarketCookie`, `changeMarket` (resets `cartId`), `ensureAnonymousId`, `sanitizeSession`. Cookie `malva-session`, HS256, 30 days.
- `lib/cache-keys.ts`: `KEY_CART`, `KEY_CART_COUNT`, `KEY_ACCOUNT`, scoped `keyOrders(customerId)` and friends, `TAG`, `TTL`.
- `lib/ct/public-cache.ts`: `cachedPublic(kind, keyParts, fn)`, the only `unstable_cache` call; public data only. `lib/ct/project.ts`: `getMarkets`.
- `lib/ct/retry.ts`: `updateWithRetry(read, write)`, one re-read on a 409, then `conflict`. Use it for every versioned update.
- `lib/ct/image-config.ts`: `cleanImageUrl`, `transformListingImageUrl`, `transformDetailImageUrl`, `transformThumbnailImageUrl`. Also callable from client components. Stored URLs stay clean.
- `lib/mappers/*`: `mapProduct`, `mapVariant`, `mapPrice`, `pickPrice`, `mapAttributes`, `mapRatingStats`, `mapImages`, `mapCategory`, `buildCategoryTree`, `mapMoney`.
- `hooks/fetcher.ts`: `fetchJson`, `jsonFetcher`, `ApiError`. No `fetch('/api/...')` in components.

Route Handler shape:

```ts
export const GET = handle('/api/orders', async () => {
  const session = await requireCustomer();
  const orders = await getCustomerOrders(session.customerId); // one lib/ct call
  return Response.json({ orders });
});
```

To change the session: `setSessionCookie(NextResponse.json(body), await createSessionToken({ ...session, cartId }))`.

New resource checklist (six files): `lib/ct/<namespace>.ts` (starts with `import 'server-only'`), `lib/mappers/<namespace>.ts`, a type in `lib/types.ts`, `app/api/<namespace>/route.ts` using `handle`, an SWR hook in `hooks/`, and a key in `lib/cache-keys.ts`.

`app/api/dev` and `app/api/health` are throwaway routes; `npm run predeploy` fails while they exist.

## Design system

- Tokens live only in `app/tokens.css`: `--ink`, `--ink-2`, `--ink-3`, `--canvas`, `--canvas-2`, `--surface`, `--line`, `--line-2`, `--accent`, `--accent-press`, `--teal`, `--teal-text`, `--danger-text`, `--ct-amber-500`, `--ct-danger`, `--stone`, `--maxw`, plus `--radius-*`, `--dur-*`, `--swatch-*`. Use the Tailwind names (`bg-canvas text-ink border-line rounded-card font-display`). Rule: no hex, no raw font, no inline radius; a re-skin changes values in `app/tokens.css` only.
- Responsive: mobile first; `mobile:` is min-width 820px, `max-mobile:` is below it. Layout utilities: `wrap`, `grid-products`, `fade-up`; type utilities: `eyebrow`, `page-title`, `hero-title`, `section-title`, `wordmark`.
- Atoms are in `components/ui/`: `Button` (`variant` ink|accent|ghost, `size` md|lg, `block`, `loading`), `ButtonLink`, `IconButton` (`label`, `icon`, `badgeCount`), `Chip` (`active`), `Field` with `Input`, `Select`, `Textarea` (`invalid`), `OptionButton` (`selected`; `disabled` needs `disabledReason`), `ColorSwatch` (`colour`, `label`, `size`, `selected`, `onSelect`), `Stepper`, `Card`, `Badge`, `AvailabilityDot`, `Rating`, `Drawer`, `Modal`, `Steps`, `Icon`. Toast: mount `ToastProvider` from `context/toast.tsx` once, then call `useToast().show(message)`.
- A link that looks like a button: use `ButtonLink`, or `buttonClasses({ variant, size, block })` on any element.
- Add an icon: append an array of path strings to `components/ui/icons.ts` (24px viewBox, 1.75 stroke, round caps, no emoji).
- Add a message key to both `messages/en-US.json` and `messages/en-CA.json` in the same commit; en-CA spells colour and favourite the Canadian way.
- Check changes by eye on `/en-US/dev/design` (dev only; removed before deploy).

## Shell and pickers (workstream F)

- Layout: `app/[brand]/[locale]/layout.tsx` renders skip link, promise bar, header, `<main id="main-content">`, footer, store picker and locale chooser. **Pages must not render their own `<main>`** (use `div` or `section`). Page layers must stay below `z-60` (the header); dialogs use `z-80` and up.
- Shell data is read once per request by `lib/shell-data.ts` (never throws; each part degrades alone). The URL locale drives the shell; the session supplies the chosen store.
- Hooks for G, H and I: `useCollectionStore()` (`store`, `stores`, `select`, `open({ sku })`, `preferShip`), `useAvailability(sku, country)`, `useCartCount()`, `useMarket()` (`switchCountry`, `switchLanguage`), `useShellUi()` (`openCart`, `registerCartDrawer`), `useToast()`. Routes: `GET /api/channels`, `GET /api/availability`, `PUT /api/session/store`, `PUT /api/session/market`, `GET /api/cart/count`, `POST /api/newsletter`.
- Single source for the free-shipping figure: `getFreeShippingThreshold(country, currency)` in `lib/ct/shipping.ts` (cart and PDP call it too). Listing links: `buildListingHref(slug, { facet: value })` in `lib/nav/listing-href.ts` (`f_<facet>` params).
- Tests for shell components: `test/shell.tsx` (`renderShell`, `stubFetch`, `routingMock`) and `test/axe.ts`. Local browser checks without credentials: `node scripts/mock-ct-server.mjs` (see its header).

## Multibrand: Malva Coffee and Malva Drinks

- One codebase, one commercetools project, one BFF (`/api/*`, unprefixed), one cart, checkout and account. Public pages live at `/{brand}/{locale}/...` (`app/[brand]/[locale]`); `/` and `/{locale}/...` redirect to `/malva-coffee/{locale}/...` (`proxy.ts`). The proxy forwards the brand as the request header `x-brand`; `lib/brand-server.ts` `getBrand()` reads it, `useBrand()` (`@/i18n/routing`) reads the route param on the client.
- `lib/brands.ts` is the one registry (selection key, inventory channel key, `pickup`, theme, home and PDP variant, tile categories). No other file hard-codes a brand rule. Adding a brand is a registry entry, seed data and its home and PDP variants.
- Navigation: `Link`, `useRouter`, `usePathname`, `redirect`, `permanentRedirect`, `getPathname` from `@/i18n/routing` still take locale-free, brand-free hrefs; `i18n/navigation.tsx` (client) and `i18n/paths.ts` add `/{brand}/{locale}`. A server `redirect` needs `brand` (from the page params, or `getBrand()`). `pageMetadata({ brand, ... })` gives the canonical under the brand.
- Catalogue: each brand has a product selection (`mcf-selection-malva-coffee`, `mcf-selection-malva-drinks`). `searchProducts` adds `productSelections = <id>` when `ctx.brand` is set (`lib/ct/product-selections.ts` `getSelectionId`, cached); the category tree for a brand is the categories of its selection plus ancestors (`getCategoryTree(locale, brand)`, a `categoriesSubTree` facet); a product of another brand is a 404 (`isInBrandSelection`). A brand without a selection in the project: the default brand sees everything, any other sees nothing.
- Cart: the line custom type `mcf-line-fulfilment` has the enum `brand`. `addLine` finds the brand on the server (`getProductBrand`), never from the request, writes `brand`, and for Malva Drinks sets `supplyChannel` to the drinks inventory channel with `fulfilment = delivery`. A brand channel is not a store: `fulfilmentOf`, `planLines`, the order mapper and the checkout clone all go by the brand. The cart view groups lines per brand (`lib/cart/brand-sections.ts`); a bag of two brands still ships as one shipment and pays as one order.
- Stock: a brand channel's entry is the SKU's online stock (`getInventoryDetail`, `getAvailabilityForSkus`, `getBrandChannelIds`).
- Theme: colours only, `html[data-brand='malva-drinks']` in `app/tokens.css` (values from the owner's `styles.css`; fonts, radii and shapes unchanged). The root layout sets `data-brand` from the header.
- Malva Drinks has no store pickup: no store pill, picker, collect chip, collection promise or `FulfilmentCards`; `POST /api/cart/lines` refuses collect and subscribe for a drinks product (`collect_not_available_in_market`).
- Seed (`seed/`): steps `drinks-catalog`, `product-selections`, `selection-membership`; drinks data is `seed/src/data/drinks.json`, written by `seed/scripts/reduce-drinks.ts` from the scraped Maison Perrier file. Drinks images are the scraped URLs as they are.

## Auth and session (workstream J)

- Pages `/[locale]/account/sign-in` and `/register` (not guarded). Routes: `/api/auth/login|register|logout|me|demo-login|demo-customers`. Error envelope with extras (`retryAfterSeconds`, `failed`): `domainError` in `lib/api-domain.ts`.
- Guards: `requireCustomerPage(currentPath)` (`lib/auth/require-customer.ts`, redirects to sign-in with `?redirect=`), `requireCustomerApi()` (= D's `requireCustomer`). Redirect targets always go through `safeRedirect` / `destinationFrom` (`lib/auth/redirect.ts`).
- Client: `useAccount()` (`customer` undefined while loading, null for a guest), `useAuthActions()` (`signIn`, `register`, `demoSignIn`, `signOut`; failures throw `AuthApiError` with `code` and `extra`). `USER_SCOPED_KEYS` in `lib/cache-keys.ts`: sign-out evicts them; a new user-scoped SWR key must start with one of those names.
- Demo sign-in (D-040): server list in `lib/auth/demo-customers.ts` (must equal `seed/src/data/customers.ts`, a test checks), env `DEMO_LOGIN_ENABLED=true` and `DEMO_LOGIN_PASSWORD`. Emails and the password never reach the browser.
- Login and register responses carry `{ customer: AppCustomer, cart: AuthCart | null }`; the session is rewritten with a fresh cookie by `signedInResponse`.
## Content and error pages (workstream P)

- Content is typed data in `content/*.ts` behind `lib/content/` (`resolveLocalized`, `Block`, `renderTokens`). Pages use `ContentPage` and `Blocks`; no raw HTML (the one `dangerouslySetInnerHTML` is `components/content/JsonLd.tsx`). Token figures come from `getPageFigures(locale)`, which never throws (800 ms race).
- Content hrefs: `lib/routes.ts` (`aboutHref`, `policyHref`, `journalHref`, `signInHref`, `searchHref`). Add a built route to `BUILT_ROUTES` in `lib/nav/footer-config.ts`.
- Error pages: one `components/error/ErrorPage.tsx` (static, no session or commerce). Policy links in checkout use `components/content/PolicyLink.tsx` (new tab).
- `POST /api/contact` needs `CONTACT_WEBHOOK_URL`; local stand-in `node scripts/dev/mock-contact-receiver.mjs`. Unknown `/api/*` answers JSON 404.

## Browse and cart core (workstream G)

- Listing URL contract: `lib/search/params.ts` (`parseListingParams`, `serializeListingParams`, `toggleFacetValue`, `removeFilter`, `listingHref`); facet definitions in `lib/search/facet-config.ts`. Path chooses scope (`/category/<slug>`, `/shop`, `/search?q=`), `f_<facet>=a,b`, `sort`, `page`, `avail=1`. Never build these URLs by hand; F's `buildListingHref` writes the same format.
- Search: `lib/search/build.ts` (pure `buildSearchRequest`), `lib/ct/search.ts` (`searchProducts`, ids only), `lib/ct/products.ts` (`getListingProjections(ids, ctx)` maps to `ProductSummary` in search order with the shopper's price). Page assembly: `lib/listing/load.ts` (`loadListing`, `loadCount`). `GET /api/search` is for the filter sheet count and widgets.
- Cards: `components/product/ProductCard.tsx` takes a `ProductSummary` (`lib/mappers/product-summary.ts`); grids use `components/listing/ProductGrid.tsx`. `data-price` on the card is minor units. Heart: `useSavedItems` (sessionStorage until L).
- Cart core: `lib/ct/cart.ts` (`getCartForSession`, `createCart`, `addLine`), `POST /api/cart/lines` (all three fulfilments since H), `GET /api/cart`, hooks `useCart`, `useAddToCart` (writes `KEY_CART` and `KEY_CART_COUNT`). `CART_SHIPPING_MODE` is in `lib/shop-config.ts`. Route error codes use the closed `ErrorCode` set (Q-G-14).
- Browser checks without credentials: `node scripts/mock-ct-server.mjs` now serves the seed catalogue (41 products, prices, stock, ratings) and a Product Search engine; regenerate `scripts/mock-fixtures/seed-fixtures.json` with `npx vitest run --config scripts/mock-fixtures/vitest.gen.config.mts`. Use `NODE_EXTRA_CA_CERTS` with the printed certificate path (not `NODE_TLS_REJECT_UNAUTHORIZED=0`, which broke next/font in dev).
- URL market wins (FIX-2, resolves Q-F-15 and Q-G-15): `proxy.ts` calls `reconcileMarket` (`lib/session-reconcile.ts`, no `server-only`, same token format as `lib/session.ts`) for every page request with a locale prefix. A session or `malva-locale` cookie in another market is rewritten to the URL locale on the request (so the page renders in it) and on the response; the cart id and collection store are dropped (a cart is bound to its currency), customer fields stay, a missing or invalid session is never created. `PUT /api/session/market` stays the only way a shopper changes market (it then navigates to the new locale, which agrees). Pages and routes may therefore treat the session market as equal to the URL locale on page requests; `/api/*` calls use the session market, which now follows the last page the browser loaded.


## Product detail (workstream H)

- Route `/[locale]/p/[slug]/[sku]`: the SKU identifies the product and is the landing variant; a wrong slug is a permanent redirect keeping the query. Selection lives in the query (`?capsulesPerPack=50&grind=filter`, `?choose=<attr>`): `lib/product/selection.ts`. Config per shape (selectors, info attributes) is `lib/product/variant-config.ts`; edit it, never the components.
- Data: `loadProductPage(sku, locale)` (`lib/pdp/load.ts`, React `cache()`, returns `ProductPageData` or null) = `getProductBySku` (Product Search exact `variants.sku`, then the projection with `productType` expanded) + `getInventoryDetail` (stock is read from inventory, never `variant.availability`) + policies + free-shipping figure. Mapper `mapProductDetail`. Test data: `test/pdp.tsx` (`podPage`, `coffeePage`, `machinePage`, `renderPdp`).
- Pure helpers: `effectiveUnitPrice`/`lineTotal` (`lib/product/price.ts`, tiers, discount wins), `resolveVariant`/`optionStates`, `podsFitMachine`/`bundleOffered`, `deliveryEstimate`, `collectionReadiness`, `addButtonState`, `formatInterval`.
- Cart: `POST /api/cart/lines` now takes all three fulfilments. `buildAddLineAction` (`lib/ct/cart.ts`) is the one place that builds `addLineItem` (collect: `supplyChannel`; subscribe: `recurrenceInfo` Fixed). Refusals are `LineRejected` answered with domain codes (`not_available_for_collection` 409 with `available`, `collect_not_available_in_market`, `unknown_store`, `unknown_policy`, `price_unavailable`) from `lib/api-domain.ts`. `GET /api/recurrence-policies?locale=` is public and cached; hook `useRecurrencePolicies`.
- Related: `getRelatedProducts`, `getCompatibleCapsules` in `lib/related.ts`; `components/pdp/RelatedStrip.tsx` is a streamed server component. M mounts reviews in `components/pdp/ReviewsSlot.tsx` and flips `REVIEWS_ENABLED`.
- The mock server now also serves one projection by id, recurrence policies and recurring prices, placeholder images and `GET /__mock/carts`.

## Reviews and ratings (workstream M)

- No moderation (D-037): a review has no state and counts at once. One review per customer and product (`uniquenessValue` `<customerId>:<productId>` plus a pre-check). Routes: `GET/POST /api/reviews`, `PATCH/DELETE /api/reviews/[id]`; rules and pure validation in `lib/reviews/validate.ts`.
- Reads use the main client (`lib/ct/reviews.ts`); writes use the isolated second client `lib/ct/review-client.ts` (D-027, env names `CTP_REVIEWS_CLIENT_ID`, `CTP_REVIEWS_CLIENT_SECRET`, optional `CTP_REVIEWS_SCOPES`). Nothing else imports it.
- UI: `components/reviews/ReviewsSection` (mounted by `components/pdp/ReviewsSlot`; `REVIEWS_ENABLED` is true) and the account tab `app/[brand]/[locale]/account/(shell)/reviews` with `MyReviews`. Hooks: `useReviews` (SWR infinite; call `revalidateReviewLists(productId)` after a write, because SWR's global `mutate(filter)` skips infinite keys), `useMyReviews`, `useReviewActions`.
- Review text is rendered as plain React text only; never `dangerouslySetInnerHTML`. Responses never carry an email or customer id (a test checks the key list).
- Mock server: `scripts/mock-fixtures/mock-reviews.mjs` (reviews from the fixtures, create, update, delete, statistics kept in step; customer `cust-1` has an order with the first product).

## Cart (workstream I)

- `GET /api/cart` returns the full `Cart` view (`lib/types.ts`; every field of the old `CartSummary` stays). Writes: `PATCH /api/cart` (`applyDiscountCode`, `removeDiscountCode`, `changeCollectionStore`), `PATCH|DELETE /api/cart/lines/[lineId]`. Every response is `{ cart }` with the engine's totals; a refused code is `422 code_not_applied { details: { reason, cart } }`. Domain codes `line_not_found`, `quantity_exceeds_stock`, `store_required`, `subscribe_line_not_switchable`, `code_not_applied` are in `lib/api-domain.ts`.
- Server: `lib/ct/cart.ts` (`getCartView`, `changeQuantity`, `removeLine`, `switchFulfilment`, `changeCollectionStore`, `applyDiscountCode`, `removeDiscountCode`, `syncShippingMethod`, `refreshPrices`, `rebuildCart`), `lib/ct/cart-enrich.ts` (one projection read, one inventory read), pure `lib/mappers/cart.ts` (`mapCart`), `lib/cart/plan.ts` (`groupKeyOf`, `groupLines`, switch and store plans, the mixed-bag contract for K in its header), `lib/cart/summary.ts`. Totals are read, never computed; only subtotal and discount are display sums.
- Client: `useCart({ initialCart, enabled })`, `useCartMutations()` (sets `KEY_CART` and the badge from each response), `CartDrawer` (mounted in the locale layout, reads the cart only when opened), `/[locale]/cart` (`components/cart/CartPage.tsx`). Each line sits in its fulfilment cluster and has a fulfilment badge (D-033); Canada renders no Collect UI.
- Region switch: `PUT /api/session/market` carries the bag over with `rebuildCart` (`CART_CARRY_OVER_ENABLED` is true); unmovable lines come back as `droppedLines` and are shown by `DroppedLinesNotice` (sessionStorage `mcf-dropped-lines`). `getCartView` also rebuilds a cart whose shipping mode differs from `CART_SHIPPING_MODE`. After sign-in `useAuthActions` refreshes `KEY_CART`.
- Tests: `test/cart.ts` (commercetools-shaped and view-shaped carts), `test/fake-carts.ts` (in-memory cart engine for route tests). The mock server has a cart engine (codes WELCOME10, COFFEE15, FREESHIP, EXPIRED10) and `POST /__mock/price|stock`.

## Checkout and confirmation (workstream K)

- Pages `/[locale]/checkout` (Review ours, then the complete hosted Checkout, D-039) and `/[locale]/checkout/confirmation[/orderId]`; `app/checkout/return/route.ts` (outside the locale, excluded in `proxy.ts`) is the payment return URL. Routes: `GET /api/checkout`, `PUT /api/checkout/pickup`, `POST /api/checkout/session|complete`, `GET /api/orders/[id]`. The cart is only ever the session's; nothing in a body names a cart.
- Mixed bags (D-033): `lib/checkout/strategy.ts` `MIXED_STRATEGY` is provisional `complete-per-group` (findings F-K-01): `preparePayments` (`lib/ct/checkout.ts`) clones the bag into one Single cart per group; ids travel in the HTTP-only cookie `mcf_pay_carts` (`lib/checkout/pay-cookie.ts`); order numbers are `orderNumberForCart(bagId)` plus `-A`, `-B`; `afterPlacement` (`lib/checkout/placed.ts`) removes the paid lines and clears the bag after the last payment. Pure planning is in `lib/checkout/fulfilment-plan.ts`; `buildFulfilmentActions` is the `Multiple` path.
- Only `lib/checkout/hosted-sdk.ts` imports the Checkout Browser SDK (ESLint exception); `lib/checkout/theme.ts` reads design tokens for its `styles`. `lib/ct/checkout-session.ts` is the one raw `fetch` (Sessions API; `CTP_CHECKOUT_APP_KEY`, optional `CTP_SESSION_URL` for the local mock only).
- Orders: see "Orders and the account area" below (one order model for the confirmation and the account). `lib/checkout/guards.ts` `EXTRA_BLOCKERS` is where N adds its sign-in rule; `lib/checkout/post-order.ts` `postOrderHooks` is N's hook.
- Mock: `scripts/mock-fixtures/mock-orders.mjs` (orders, Sessions API, `POST /__mock/place-order`); `plans/evidence/K/mock-flow.mjs` drives the whole flow through the API. Dev tool: `cd seed && npm run seed:order -- state|ship|deliver|return ...` (see "Orders and the account area").

## Orders and the account area (workstreams K and L)

- **One order model.** `OrderView` in `lib/types.ts` serves the confirmation, the account list and the account detail. Besides K's fields it carries `status` (`OrderStatusKind`, combining collection state and shipment state, `lib/account/order-status.ts`), `hasCollect`/`hasShip`, `collect[]` (with `lat`/`lng`), top-level `deliveries` (parcels with tracking links for known carriers, single or multiple shipping), `returns`, `canReturn`, `returnWindowEndsAt` (`RETURN_WINDOW_DAYS` from `lib/shop-config.ts`, counted from `lastModifiedAt`), `returnable` (units left per line) and per line `sku`, `storeName`, `unitCents`, `priceCents` (line total). Never add a second order type; extend this one.
- Server: `lib/mappers/order.ts` (`mapOrder`, pure; `returnableUnits`, `mapOrderState`) and `lib/ct/orders.ts`. K reads: `getOrderView`, `ensureOrderState`, `getLinkedOrders`. Account reads and writes: `listOrders`, `countOrders`, `getCustomerOrderByNumber`/`getCustomerOrderById` (null for an unknown and a foreign order alike), `addReturn`, `getOrderStateIds`. `lib/account/load-order.ts` `loadAccountOrder` is the page's read (ownership check, then `ensureOrderState`). One expansion list (`ORDER_EXPAND`) for every read.
- Routes: `GET /api/orders` (the signed-in customer's list as `OrderView[]`, filter and paging), `GET /api/orders/[id]` (the one detail read; guest orders by id, member orders for the owning session, otherwise `404 order_not_found`), `POST /api/orders/[id]/returns` and `/reorder` (customer only; unknown and foreign are the same 404), `GET /api/account/summary`.
- Client: `useOrderStatus(orderId, initial?)` (`hooks/useOrderStatus.ts`) is the only single-order hook (SWR key `keyOrder(customer, orderId)`, 30 s polling while a collect order is not `collected` or cancelled); `useOrders(filter, page)` for the list; `useOrderActions` (`startReturn`, `reorder`; a return writes the new view into the order's SWR key). The tracker is `components/order/OrderStatusTrack` (the account shows it for orders with collect lines; no state counts as `ordered`). `OrderStatusPill`, `OrderCard`, `DeliveryList`, `ReturnList`, `ReturnDialog` stay under `components/account/orders/`.
- Address validation: `lib/account/address-validate.ts` (US and CA postal, state and phone formats) uses `NAME_PATTERN` and `SHOP_COUNTRIES` from `lib/checkout/validate.ts`.
- Test builders: `orderView()` in `test/checkout.ts` (view shape), `ctOrder()`/`ctLine()`/`collectLine()` in `test/orders.ts` (commercetools shape).
- Dev tool: one CLI, `cd seed && npm run seed:order -- <state|ship|deliver|return> --order-number <n> [--dry-run]` (`seed/src/order-ops.ts`): `state --to preparing|ready-for-collection|collected`, `ship [--partial]`, `deliver`, `return --set Returned|BackInStock|Unusable|Refunded|NotRefunded`.

## Account area (workstream L)

- Shell: `app/[brand]/[locale]/account/(shell)/layout.tsx` gives a signed-in customer `AccountShell` (tabs, header); every page calls `requireCustomerPage('/account/<tab>')`. The Collection tab is US only (404 in Canada). The order detail page is `/account/orders/[orderNumber]` (read by number on the server, then the client follows it by id).
- Server: `lib/ct/reorder.ts`, `addresses.ts`, `customer.ts`, `payment-methods.ts`, `shopping-lists.ts`; pure rules in `lib/account/*` (order status, returns window, address policy and validation). Orders: see above.
- Payment methods are read only (token never leaves the server); scopes are `view_payment_methods` and `manage_payment_methods`. Remove sets Inactive (a default method is first set to non-default).
- `useSavedItems` keeps its API: sessionStorage for guests, the server shopping list for signed-in customers (merged once at sign-in).
- Mock server: `scripts/mock-fixtures/mock-account.mjs` (orders in every state for Maya US, Priya Canada, a foreign order for Liam).

## Subscriptions (workstream N)

- The platform creates the recurring orders itself when an order with recurring lines is placed (documented, D-026; live confirmation is M-N-04). We only read and change them. Server: `lib/ct/recurring-orders.ts` (`listRecurringOrders`, `getRecurringOrder`, `applyRecurringAction`, `listPendingSubscriptions`; scope `manage_recurring_orders`, OA-02), pure state rules and the one update action per request in `lib/ct/subscription-plan.ts` (`planAction`, `parseSubscriptionAction`, `SubscriptionRejected`), mapper `lib/mappers/recurring-order.ts` (`Subscription`, `PendingSubscription` in `lib/types.ts`). Never cached on the server; a foreign or unknown id is the same 404.
- Routes: `GET /api/recurring-orders[?originOrderId=]`, `GET|PUT /api/recurring-orders/[id]` with `{ action: pause | resume | cancel | skip | setInterval }` (JSON only, 415 otherwise; the body never carries a version or customer). Domain codes `invalid_state`, `subscription_unavailable`, `version_conflict`. Hooks: `useSubscriptions` (key `keyRecurringOrders(customerId)`), `useSubscriptionActions`.
- Skip uses a cumulative `Counter` (`totalToSkip + 1`); a schedule change is refused while a skip is pending (documented platform rule). Both are unverified live (Q-N-17, Q-N-18).
- UI: `components/account/subscriptions/*` (the Subscriptions tab), `components/checkout/SubscriptionNote.tsx` (inside K's `OrderSubscriptionCard`, retries after 5 s and 15 s). Price lock text `subscription.priceLock` is shown because every subscribe line is `Fixed`; copy lives in the `subscription` message namespace.
- Guest rule: `subscribeNeedsAccount` in `lib/checkout/guards.ts` is registered in `EXTRA_BLOCKERS`; K's Review stage shows a sign-in notice and disables Continue; session and pickup answer `401 sign_in_required`. `lib/checkout/subscription-hook.ts` is registered in `postOrderHooks` (logs ids and counts only).
- Mock server: `scripts/mock-fixtures/mock-recurring.mjs` creates recurring orders when `POST /__mock/place-order` runs (`MOCK_RECURRING=0` to switch off), serves `/recurring-orders`, `POST /__mock/recurring/seed { customerId }` and `/__mock/recurring/process { id }`. It implements documented behaviour, not measured behaviour.


## Shopping assistant (workstream T)

- Off unless `ASSISTANT_ENABLED=true`. It calls the storefront's own commercetools modules (`lib/ct/*`, `lib/mappers/*`) and nothing else; it never places an order. The Shopper MCP was removed in T2 (D-055). Code: `lib/agent/**` (port of Apache-2.0 commerce-agents; files carry the 3-line header and are listed in `NOTICE`), routes `app/api/assistant/*`, UI `components/assistant/**` and `context/assistant-context.tsx`.
- Boundaries (lint): `lib/agent/**` imports no `lib/ct`, `lib/mappers`, `lib/session`, `lib/api` or `@commercetools/*`; what it needs from the storefront is injected: the route layer builds `StorefrontApiBackend` (`lib/ct/assistant-backend.ts`) from the cookie session and passes it to the agent. `@anthropic-ai/sdk` and `@netlify/blobs` are importable only under `lib/agent/**`. UI code never imports `lib/agent/**`.
- Trust rules to keep: the model supplies ids and prose only (every displayed fact is joined server-side); cart writes need provenance (a card click is the exception, it keeps the caps and the options hold); the turn body is `{ message }` only and the transcript is server-owned; the prompt and tool bytes are frozen (`lib/agent/shopping/prompt.test.ts` pins the hash: change them on purpose, never by accident).
- Money: storefront amounts are minor units, converted to major-unit floats in `lib/agent/shopping/money.ts` only; the UI formats agent amounts with `useAgentMoney()` and cent-exact fields with `useCentMoney()` (`components/assistant/money.ts`), never `formatMoney` directly on an agent field.
- "Continue in my bag" is a link to `/cart`: the assistant writes into the shopper's bag itself, so there is no adopt step. The bag is created when the assistant session starts, if the shopper has none (`lib/ct/assistant-cart.ts`); a lost bag mid-turn asks the shopper to reload.

## CIL (workstreams X)

Plans: `../plans/cil/` (README, ARCHITECTURE decisions DX-01..19, ROUTE-MAP, one file per workstream X0..X9). CIL is the Commerce Integration Layer (a GraphQL BFF per project); it is called only from the server.

- Clients: `lib/cil/graphql.ts` (`cilQuery(document, variables, { token })`, typed documents from `lib/cil/documents/*.graphql` through `npm run cil:codegen`; never a query in a template literal), `lib/cil/identity.ts` (sessions; `patchPresentment` returns a NEW token), `lib/cil/urls.ts` and `lib/cil/config.ts` (env `CIL_*`), `lib/cil/errors.ts` (`CilError`, `CilSkip`, `userErrorToApp`), `lib/cil/money.ts` and `lib/cil/enums.ts` (pure, the only two files a client component may import).
- Switch rule (DX-05): `CIL_DOMAINS` lists the domains that use CIL (`session,catalog,lists,account,stores,reviews,subscriptions`). Empty means every domain runs on `lib/ct`, and a switched-off domain makes no CIL call. `cilEnabled(domain)` is the only reader.
- Fallback rule (DX-12): wrap each route's CIL path in `withCilFallback(domain, cil, legacy)`. A `CilSkip` or a `CilError` on a read runs the `lib/ct` path once. No usable CIL shopper session falls back; it never signs the shopper out.
- Writes never fall back (DX-13): `withCilFallback(..., { write: true })` turns a `CilError` into 503 and never runs `lib/ct`, so a write cannot happen twice.
- Proxy-safe files (`urls`, `identity`, `errors`, `money`, `enums`, and X1's cookie and upkeep files) import nothing server-only; `lib/architecture.test.ts` checks it. Tests never call CIL: use `node scripts/mock-cil-server.mjs` (fixtures in `scripts/mock-cil/fixtures/`, recorded with `scripts/cil/record.mjs`); `node scripts/cil/smoke.mjs` is the live check.
- Companion rule (X1): the platform session stays the source of truth. After a successful platform sign-in or registration the server also signs in to CIL and sets the `malva-cil` cookie (signed, holds the CIL token, `cid`, market); any CIL failure only logs `cil_companion_failed` (step and kind, never a password or email) and sets nothing. Logout revokes (best effort) and deletes it; a market switch PATCHes presentment (returns a NEW token) or deletes the cookie. `proxy.ts` calls `upkeepShopperCookie` on page loads only (refresh when under 24 h left, 2.5 s limit).
- `getShopperToken()` (`lib/cil/shopper.ts`) is how a route gets the CIL token: it never calls CIL and throws `CilSkip` (`no_session`, `other_customer`, `expired`), which `withCilFallback` turns into the `lib/ct` path.
- Rollout (X8): `node scripts/cil/parity-all.mjs <offUrl> <onUrl>` compares every read between a server with `CIL_DOMAINS` empty and one with domains on (known difference: free-text search is broader on CIL). `scripts/cil/drill-cookie.mjs` (tampered cookie), `scripts/cil/timing.mjs` (p50/p95 and a 50-call burst), `scripts/cil/ct-usage.mjs` (removal candidates, see `plans/cil/REMOVAL-CANDIDATES.md`). `CIL_AUTH_URL` and `CIL_GRAPHQL_URL` are ignored in production builds; to simulate an unreachable CIL on `next start` set `CIL_REGION` to an invalid host. Production switch order and rollback: `plans/TODO-MANUAL-TESTING.md` (SO-X-a).

