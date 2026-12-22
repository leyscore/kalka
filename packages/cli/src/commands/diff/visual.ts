import { writeFile } from 'node:fs/promises'

import { defineCommand } from 'citty'
import { isUndefined, omitBy } from 'es-toolkit'
import { toUint8Array } from 'js-base64'

import type { Rect } from '@kalka/scene-graph/primitives'

import { optionalNumber } from '#cli/args'
import { dim, kv, ok, summary } from '#cli/format'
import { print, printJSON, stop } from '#cli/output'
import { runTool } from '#cli/read-document'

import { layerPair } from './layers'

interface PixelDiff {
  error?: string
  base64?: string
  changedPixels?: number
  totalPixels?: number
  changedRatio?: number
  changedBounds?: Rect | null
  sizeChanged?: boolean
}

function printPixels(diff: PixelDiff): void {
  const { changedPixels = 0, totalPixels = 0, changedRatio = 0, changedBounds, sizeChanged } = diff
  print(summary({ 'changed pixels': changedPixels, 'total pixels': totalPixels }))
  print(kv('changed', `${(changedRatio * 100).toFixed(2)}%`))
  if (changedBounds) {
    const { x, y, width, height } = changedBounds
    print(kv('region', `${width}×${height} at ${x}, ${y}`))
  }
  if (sizeChanged) print(dim('  Rendered sizes differ; the smaller side is padded.'))
}

export default defineCommand({
  meta: { description: 'Pixel diff between two rendered nodes, written as a PNG' },
  args: {
    ...layerPair,
    output: { type: 'string', alias: 'o', description: 'Diff PNG path', required: true },
    scale: { type: 'string', description: 'Render scale before the max-edge limit (default: 1)' },
    'max-edge': { type: 'string', description: 'Maximum image width or height (default: 1280)' },
    threshold: {
      type: 'string',
      description: 'Color tolerance 0–1; smaller is stricter (default: 0.1)'
    }
  },
  async run({ args }) {
    const { file, from, to, output } = args
    const limits = {
      scale: optionalNumber(args.scale),
      maxEdge: optionalNumber(args['max-edge']),
      threshold: optionalNumber(args.threshold)
    }
    const input = { from, to, ...omitBy(limits, isUndefined) }
    const { result } = await runTool<PixelDiff>(file, 'diff_visual', input, args)
    // The image goes to its file, and stays out of what is printed.
    const { base64, ...diff } = result
    if (diff.error || !base64) return stop(diff.error ?? 'Visual diff produced no image')
    await writeFile(output, toUint8Array(base64))
    if (args.json) return printJSON({ ...diff, output })
    print(ok(`Wrote ${output}`))
    return printPixels(diff)
  }
})
