import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

import {
  buildGeneratedGraph,
  type GeneratedDocumentSpec
} from '@kalka/app-benchmark-tools/documents'
import { exportFigFile } from '@kalka/core/io'

/**
 * Generated documents sized like the showcase files of the stress tests: 20,000 and 100,000
 * leaf layers over 165 and 825 artboards. They are built with the app benchmark's generator, so
 * any checkout measures the same bytes, and real files come in through `--fig`.
 */
export const GENERATED = {
  'generated-20k': { name: 'generated-20k', leaves: 20_000, artboards: 165 },
  'generated-100k': { name: 'generated-100k', leaves: 100_000, artboards: 825 }
} satisfies Record<string, GeneratedDocumentSpec>

export type GeneratedName = keyof typeof GENERATED

export function isGeneratedName(name: string): name is GeneratedName {
  return Object.hasOwn(GENERATED, name)
}

/** A document the bench opens: its report name and the `.fig` it reads. */
export interface BenchDocument {
  name: string
  path: string
}

/**
 * Writes the generated `.fig` under `dir` unless it is already there. The generator changes
 * rarely; delete the folder to rebuild after it does.
 */
export async function ensureGenerated(dir: string, name: GeneratedName): Promise<BenchDocument> {
  const spec = GENERATED[name]
  const path = join(dir, `${spec.name}.fig`)
  if (!existsSync(path)) {
    await mkdir(dir, { recursive: true })
    await writeFile(
      path,
      await exportFigFile(buildGeneratedGraph(spec), { documentName: spec.name })
    )
  }
  return { name, path }
}

/** A real file given on the command line, named after it without its extension. */
export function figDocument(path: string): BenchDocument {
  return { name: basename(path).replace(/\.fig$/i, ''), path }
}
