// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
/**
 * The `malva` schema extension (workstream X3, DX-06): reads the core schema lacks, from the commercetools HTTP API with a
 * read-only client of its own (ctx.config, D2). Root fields return public data only; shopper data hangs off the federation
 * entity `Customer`. No mutation.
 */
import { typeDefs } from './schema';
import { Customer } from './resolvers/customer';
import { Product } from './resolvers/product';
import { Query } from './resolvers/query';

export { typeDefs };
export const resolvers = { Query, Product, Customer };
