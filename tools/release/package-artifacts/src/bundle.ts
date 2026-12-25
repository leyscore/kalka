import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import type { Rolldown, UserConfig } from 'tsdown'
import * as v from 'valibot'

const EntriesSchema = v.object({
  exports: v.record(
    v.string(),
    // An export without a source of its own, such as a manifest, is not built.
    v.fallback(v.object({ bun: v.string(), import: v.string() }), { bun: '', import: '' })
  )
})

/** What a package publishes, as the source of each file: Bun reads the one, others the other. */
function publishedFiles(folder: string): Record<string, string> {
  const manifest: unknown = JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8'))
  const files = Object.values(v.parse(EntriesSchema, manifest).exports).filter(({ bun }) => bun)
  return Object.fromEntries(files.map((file) => [path.parse(file.import).name, file.bun]))
}

const RAW = /\?raw$/

/** Puts a file imported with `?raw`, such as a schema, in the code as its text. */
export const rawImports: Rolldown.Plugin = {
  name: 'raw-imports',
  load: {
    filter: { id: RAW },
    handler: async (id) =>
      `export default ${JSON.stringify(await readFile(id.replace(RAW, ''), 'utf8'))}`
  }
}

/**
 * How a package that runs anywhere is bundled: a file for each thing it exports, and the modules
 * these share each in a chunk at its place in `src`, so that an app loads only what it uses.
 * What the manifest lists as a dependency stays an import.
 */
export function sharedModules(folder: string): UserConfig {
  const sources = path.join(folder, 'src')
  const chunkName = (id: string) => {
    const [file] = id.split('?')
    const inSources = path.relative(sources, file)
    const name = inSources.startsWith('..') ? path.basename(file) : inSources
    return `chunks/${name.replace(/\.tsx?$/, '')}`
  }
  return {
    entry: publishedFiles(folder),
    platform: 'neutral',
    dts: true,
    sourcemap: true,
    plugins: [rawImports],
    hash: false,
    treeshake: { moduleSideEffects: false },
    deps: { onlyBundle: false },
    outputOptions: {
      minifyInternalExports: false,
      codeSplitting: { groups: [{ test: /(?<!\.d\.c?ts)$/, name: chunkName }] }
    }
  }
}
