// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
// The SDL of plans/cil/workstreams/X3 section 3 (frozen). schema.contract.graphql holds the same text; a test compares them.
export const typeDefs = `
extend schema @link(url: "https://specs.apollo.dev/federation/v2.3", import: ["@key", "@external", "@requires"])

type Query {
  "Collection stores of a country: supply channels with role InventorySupply and a key starting with mcf-store-. Public. Each record's json is an allowlisted commercetools Channel (DX-19)."
  collectionStores(country: String!): [MalvaRecord!]!
  "Inventory entries of up to 50 SKUs, across every supply channel and the online entry. Public."
  storeStock(skus: [String!]!): [MalvaStockEntry!]!
  "Every recurrence policy. Public. Each record's json is an allowlisted commercetools RecurrencePolicy."
  recurrencePolicies: [MalvaRecord!]!
  "One page of a product's reviews. productId is the commercetools product id. Public. Each record's json is an allowlisted commercetools Review with no customer reference."
  productReviews(productId: ID!, offset: Int! = 0, limit: Int! = 5, sort: MalvaReviewSort! = NEWEST): MalvaReviewPage!
}

"A commercetools resource reduced to an allowlist, as JSON text. Parse it and pass it to the app's existing mapper (DX-19)."
type MalvaRecord {
  id: ID!
  json: String!
}

type MalvaStockEntry {
  sku: String!
  "Supply channel id; null for the online entry, which has no channel."
  channelId: ID
  channelKey: String
  availableQuantity: Int!
  restockableInDays: Int
  expectedDelivery: String
  minCartQuantity: Int
  maxCartQuantity: Int
}

enum MalvaReviewSort { NEWEST HIGHEST LOWEST }

type MalvaReviewPage {
  total: Int!
  reviews: [MalvaRecord!]!
}

type MalvaRatingStats {
  average: Float!
  count: Int!
  oneStar: Int!
  twoStars: Int!
  threeStars: Int!
  fourStars: Int!
  fiveStars: Int!
}

type MalvaMoney {
  centAmount: Int!
  currencyCode: String!
}

type MalvaRecurringPrice {
  sku: String!
  policyId: ID!
  value: MalvaMoney!
}

"A variant's SKU and its commercetools variant id (an integer, 1 for the master variant)."
type MalvaVariantRef {
  sku: String!
  variantId: Int!
}

extend type Product @key(fields: "id") {
  id: ID! @external
  _ctId: ID! @external
  "The commercetools product id (DX-07)."
  ctId: ID! @requires(fields: "_ctId")
  "Null when the product has no reviews."
  ratingStats: MalvaRatingStats @requires(fields: "_ctId")
  "Recurring (subscription) prices of every variant in one currency and country."
  recurringPrices(currency: String!, country: String!): [MalvaRecurringPrice!]! @requires(fields: "_ctId")
  "Every variant's SKU with its commercetools variant id (saved items key on it)."
  variantRefs: [MalvaVariantRef!]! @requires(fields: "_ctId")
}

extend type Customer @key(fields: "id") {
  id: ID! @external
  _ctId: ID! @external
  "The signed-in customer's recurring orders. Each record's json is an allowlisted commercetools RecurringOrder."
  subscriptions: [MalvaRecord!]! @requires(fields: "_ctId")
}
`;
