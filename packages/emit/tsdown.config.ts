import { basename } from 'node:path'

import { defineConfig } from 'tsdown'

/** The chunk a module goes in: one with its own path in `src`, so a stack trace still names it. */
function chunkOf(moduleId: string): string {
  const [file] = moduleId.split('?')
  const [, inSource] = /.*[\\/]src[\\/](.+)$/.exec(file) ?? []
  const path = inSource?.replaceAll('\\', '/') ?? basename(file)
  return `chunks/${path.replace(/\.tsx?$/, '')}`
}

export default defineConfig({
  entry: { index: 'src/index.ts' },
  outDir: 'dist',
  clean: true,
  // It runs in the app, in the CLI and in a browser alike.
  platform: 'neutral',
  format: 'esm',
  hash: false,
  dts: true,
  sourcemap: true,
  treeshake: { moduleSideEffects: false },
  deps: { onlyBundle: false, neverBundle: [/^node:/] },
  outputOptions: {
    minifyInternalExports: false,
    codeSplitting: { groups: [{ name: chunkOf, test: (id) => !/\.d\.c?ts$/.test(id) }] }
  }
})
