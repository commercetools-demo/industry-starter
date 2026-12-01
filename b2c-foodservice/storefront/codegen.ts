import type { CodegenConfig } from '@graphql-codegen/cli';

// X0-03. `npm run cil:codegen` builds cil/schema/client.graphql first (scripts/cil/client-schema.mjs).
const config: CodegenConfig = {
  schema: 'cil/schema/client.graphql',
  documents: 'lib/cil/documents/**/*.graphql',
  ignoreNoDocuments: false,
  generates: {
    'lib/cil/__generated__/graphql.ts': {
      plugins: ['typescript', 'typescript-operations', 'typed-document-node'],
      config: {
        enumsAsTypes: true,
        useTypeImports: true,
        scalars: { DateTime: 'string', Date: 'string', Url: 'string', JSON: 'unknown' },
      },
    },
  },
};

export default config;
