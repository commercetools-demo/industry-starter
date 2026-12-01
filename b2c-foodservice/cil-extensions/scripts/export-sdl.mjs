// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
// Writes the extension's SDL into the storefront (cil/schema/malva.graphql), where `npm run cil:codegen` reads it.
//   node scripts/export-sdl.mjs && (cd ../storefront && npm run cil:codegen)
// Needs Node with type stripping (22.18+ or 24).
import { writeFileSync } from 'node:fs';
import { typeDefs } from '../extensions/malva/src/schema.ts';

const target = new URL('../../storefront/cil/schema/malva.graphql', import.meta.url);
writeFileSync(target, `${typeDefs.trim()}\n`);
console.log(`wrote ${target.pathname}`);
