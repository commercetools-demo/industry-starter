// X0-03: builds the schema a CIL client sees (what the gateway publishes) from the core subgraph SDL and our extension SDL.
// Output: cil/schema/client.graphql (git-ignored). Usage: node scripts/cil/client-schema.mjs
// Only the `graphql` package is used.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Kind, buildASTSchema, parse, printSchema, visit } from 'graphql';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const has = (node, name) => (node.directives ?? []).some((d) => d.name.value === name);

/** Parses SDL and drops `extend schema` (it only carries @link). */
function parseSubgraph(sdl) {
  const ast = parse(sdl);
  return { ...ast, definitions: ast.definitions.filter((d) => d.kind !== Kind.SCHEMA_EXTENSION && d.kind !== Kind.SCHEMA_DEFINITION) };
}

/** Our extension SDL: root `type Query` becomes `extend type Query`; fields marked @external already exist in core. */
function prepareExtension(ast, coreTypeNames = new Set()) {
  const definitions = [];
  for (const def of ast.definitions) {
    if (def.kind === Kind.OBJECT_TYPE_DEFINITION && coreTypeNames.has(def.name.value) && def.name.value !== 'Query' && def.name.value !== 'Mutation') {
      // An entity (Product, Customer) re-declared with its key: the key field and @external fields already exist in core.
      definitions.push({ ...def, kind: Kind.OBJECT_TYPE_EXTENSION, fields: (def.fields ?? []).filter((f) => !has(f, 'external') && f.name.value !== 'id') });
    } else if (def.kind === Kind.OBJECT_TYPE_DEFINITION && (def.name.value === 'Query' || def.name.value === 'Mutation')) {
      definitions.push({ ...def, kind: Kind.OBJECT_TYPE_EXTENSION });
    } else if (def.kind === Kind.OBJECT_TYPE_EXTENSION) {
      definitions.push({ ...def, fields: (def.fields ?? []).filter((f) => !has(f, 'external')) });
    } else {
      definitions.push(def);
    }
  }
  return { ...ast, definitions };
}

/** Removes every definition, field, argument, input field and enum value marked @inaccessible. */
function dropInaccessible(ast) {
  return visit(ast, {
    enter(node) {
      if (
        [
          Kind.OBJECT_TYPE_DEFINITION, Kind.INTERFACE_TYPE_DEFINITION, Kind.INPUT_OBJECT_TYPE_DEFINITION, Kind.UNION_TYPE_DEFINITION,
          Kind.ENUM_TYPE_DEFINITION, Kind.SCALAR_TYPE_DEFINITION, Kind.FIELD_DEFINITION, Kind.INPUT_VALUE_DEFINITION, Kind.ENUM_VALUE_DEFINITION,
        ].includes(node.kind) &&
        has(node, 'inaccessible')
      ) {
        return null;
      }
      return undefined;
    },
  });
}

export function buildClientSchemaSdl(coreSdl, malvaSdl) {
  const federationNames = new Set(['key', 'shareable', 'inaccessible', 'external', 'requires', 'provides', 'override', 'tag']);
  const core = parseSubgraph(coreSdl);
  const coreTypeNames = new Set(core.definitions.filter((d) => d.kind === Kind.OBJECT_TYPE_DEFINITION).map((d) => d.name.value));
  const combined = {
    kind: Kind.DOCUMENT,
    definitions: [...core.definitions, ...prepareExtension(parseSubgraph(malvaSdl), coreTypeNames).definitions],
  };
  // @inaccessible is read from the AST: printSchema does not print directive uses, so it must go before any print.
  const stripped = visit(dropInaccessible(combined), {
    Directive(node) {
      return federationNames.has(node.name.value) ? null : undefined;
    },
  });
  return printSchema(buildASTSchema(stripped));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const core = readFileSync(resolve(root, 'cil/schema/core.graphql'), 'utf8');
  const malva = readFileSync(resolve(root, 'cil/schema/malva.graphql'), 'utf8');
  writeFileSync(resolve(root, 'cil/schema/client.graphql'), buildClientSchemaSdl(core, malva));
  console.log('wrote cil/schema/client.graphql');
}
