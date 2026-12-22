import { defineCommand } from 'citty'

import { appOptions, documentArg, optionalNumber } from '#cli/args'
import { runTool } from '#cli/read-document'

import { printComparison, type Comparison } from './patch'

/** The two layers to compare, and their document. */
export const layerPair = {
  ...documentArg,
  from: { type: 'string', description: 'Source node ID', required: true },
  to: { type: 'string', description: 'Target node ID', required: true },
  ...appOptions
} as const

export const create = defineCommand({
  meta: { description: 'Property diff between two node trees as a unified patch' },
  args: {
    ...layerPair,
    depth: { type: 'string', description: 'Max tree depth (default: 10)' }
  },
  async run({ args }) {
    const { file, from, to, json } = args
    const depth = optionalNumber(args.depth)
    const input = depth === undefined ? { from, to } : { from, to, depth }
    printComparison((await runTool<Comparison>(file, 'diff_create', input, args)).result, json)
  }
})

export const jsx = defineCommand({
  meta: { description: 'Structural diff between two nodes as design JSX' },
  args: layerPair,
  async run({ args }) {
    const { file, from, to, json } = args
    const { result } = await runTool<Comparison>(file, 'diff_jsx', { from, to }, args)
    printComparison(result, json)
  }
})

export const show = defineCommand({
  meta: { description: 'Preview the patch that setting JSX attributes on a node would produce' },
  args: {
    id: { type: 'positional', description: 'Node ID', required: true },
    ...documentArg,
    attributes: {
      type: 'string',
      description: 'JSX attributes to set, e.g. \'w={200} bg="#FF0000"\'',
      required: true
    },
    ...appOptions
  },
  async run({ args }) {
    const { file, id, attributes, json } = args
    const { result } = await runTool<Comparison>(file, 'diff_show', { id, attributes }, args)
    printComparison(result, json)
  }
})
