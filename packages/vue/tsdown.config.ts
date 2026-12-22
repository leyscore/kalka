import { basename, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'tsdown'
import raw from 'unplugin-raw/rolldown'
import vue from 'unplugin-vue/rolldown'

const SOURCES = fileURLToPath(new URL('./src', import.meta.url))

/** One output file per module: at its place in `src`, or under its own name from a dependency. */
function outputName(id: string) {
  const [file] = id.split('?')
  const inSources = relative(SOURCES, file)
  return inSources.startsWith('..')
    ? basename(file)
    : inSources.replaceAll('\\', '/').replace(/\.(vue|ts)$/, '')
}

// What package.json lists as a dependency stays an import, except the drag and drop library:
// its subpaths are folders, which Node cannot import from an ES module.
export default defineConfig({
  entry: { index: 'src/index.ts' },
  platform: 'browser',
  plugins: [raw(), vue()],
  deps: { alwaysBundle: [/^@atlaskit\//], onlyBundle: false },
  treeshake: { moduleSideEffects: false },
  dts: { vue: true, sourcemap: true },
  sourcemap: true,
  hash: false,
  inputOptions: {
    preserveEntrySignatures: 'allow-extension',
    checks: { pluginTimings: false }
  },
  outputOptions: {
    minifyInternalExports: false,
    codeSplitting: { groups: [{ test: /(?<!\.d\.c?ts)$/, name: outputName }] }
  }
})
