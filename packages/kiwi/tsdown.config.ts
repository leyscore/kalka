import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'

import { defineConfig, type Rolldown } from 'tsdown'

const RAW = /\?raw$/

/** Puts a file imported with `?raw`, as the schema is, in the code as its text. */
const rawImports: Rolldown.Plugin = {
  name: 'raw-imports',
  load: {
    filter: { id: RAW },
    handler: async (id) =>
      `export default ${JSON.stringify(await readFile(id.replace(RAW, ''), 'utf8'))}`
  }
}

/** The files published on their own, each under the path of its source. */
const PUBLIC = ['codec', 'container', 'guid', 'parse'].map((name) => `fig/${name}`)

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'schema-runtime': 'src/schema-runtime/index.ts',
    fig: 'src/fig/index.ts',
    ...Object.fromEntries(PUBLIC.map((path) => [path, `src/${path}.ts`]))
  },
  outDir: 'dist',
  platform: 'neutral',
  hash: false,
  dts: true,
  sourcemap: true,
  plugins: [rawImports],
  deps: { onlyBundle: false },
  // The bundled schema is parsed as its module loads, which is no reason to keep it unused.
  treeshake: { moduleSideEffects: false },
  outputOptions: {
    chunkFileNames: ({ name }) => `chunks/${basename(name)}.js`
  }
})
