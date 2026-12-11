/**
 * Compares what CanvasKit replays from display lists with what Chromium draws, artboard by
 * artboard, for a document.
 *
 *   bun tools/dev/preview-diff/src/cli.ts <document> --out <folder> [--limit 20] [--scale 1]
 *
 * Writes each artboard's page, list and pictures under the folder, with `report.json` and
 * `report.md`. Needs the render host: `bun run --cwd electron build:render-host`.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { initCanvasKit } from '@kalka/core/io/formats/raster'
import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools/workspace'

import { compareArtboard, type ArtboardResult } from './compare'
import { RenderHost } from './host'
import { artboardsOf, loadGraph, writeArtboardPage } from './pages'
import { DIFF_TARGET_PERCENT, markdownReport, summarize } from './report'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    limit: { type: 'string', default: '0' },
    scale: { type: 'string', default: '1' }
  }
})
const [document] = positionals
if (!document || !values.out) {
  console.error(
    'Usage: bun tools/dev/preview-diff/src/cli.ts <document> --out <folder> [--limit n] [--scale n]'
  )
  process.exit(2)
}

const root = await resolveWorkspaceRoot(process.cwd())
const out = resolve(values.out)
const scale = Number(values.scale) || 1
await mkdir(out, { recursive: true })
const graph = await loadGraph(resolve(document))
const artboards = artboardsOf(graph, Number(values.limit) || 0)
const ck = await initCanvasKit()
const host = await RenderHost.start(root)
const fontFiles = new Map<string, Uint8Array>()
const results: ArtboardResult[] = []
try {
  for (const [done, artboard] of artboards.entries()) {
    const page = await writeArtboardPage(graph, artboard, join(out, 'artboards'))
    if (!page) continue
    results.push(
      await compareArtboard(ck, host, page, fontFiles, {
        scale,
        sideBySideAbove: DIFF_TARGET_PERCENT
      })
    )
    if ((done + 1) % 20 === 0) console.log(`${done + 1} of ${artboards.length}`)
  }
} finally {
  host.close()
}
await writeFile(
  join(out, `report@${scale}.json`),
  JSON.stringify({ summary: summarize(results), results }, null, 2)
)
const report = markdownReport(basename(document), scale, results)
await writeFile(join(out, `report@${scale}.md`), report)
console.log(report)
process.exit(0)
