import { countBy } from 'es-toolkit/array'
import * as v from 'valibot'

import { parseJSXAttributes, sceneNodeAttributes } from '@kalka/design-jsx'

import { toolNumber, nodeIdInput, nodeComparisonInput } from '#core/tools/input'
import { defineTool } from '#core/tools/schema'

import { applyEdits } from './apply'
import { checkEdits, messageOf } from './check'
import { treeEdits, type TreeEdit } from './edits'
import { parsePatch, printPatch } from './patch'
import { patchResult } from './result'

const DEFAULT_DEPTH = 10

const notFound = (id: string) => ({ error: `Node "${id}" not found` })

const depthInput = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(0),
  v.description(`Max tree depth (default: ${DEFAULT_DEPTH})`)
)

export const diffCreate = defineTool({
  name: 'diff_create',
  description:
    'Patch that turns one node tree into another, as JSX attribute changes per node plus moved, added, and removed children. Children are matched by name. Apply it to the first tree with diff_apply.',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({
    ...nodeComparisonInput.entries,
    depth: v.optional(toolNumber(depthInput))
  }),
  execute: ({ graph }, { from, to, depth = DEFAULT_DEPTH }) => {
    const missing = [from, to].find((id) => !graph.hasNode(id))
    if (missing !== undefined) return notFound(missing)
    const roots = [
      { graph, id: from },
      { graph, id: to }
    ] as const
    return patchResult(treeEdits(...roots, { match: 'path', depth, ignoreRootName: true }))
  }
})

export const diffShow = defineTool({
  name: 'diff_show',
  description:
    'Preview setting JSX attributes on a node, without changing it. Returns the patch, which diff_apply applies.',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({
    id: nodeIdInput,
    attributes: v.pipe(
      v.string(),
      v.description(
        'JSX attributes to set, named as the JSX export writes them. Example: w={200} bg="#FF0000" opacity={0.5}'
      )
    )
  }),
  execute: ({ graph }, { id, attributes }) => {
    const layer = graph.getNode(id)
    if (!layer) return notFound(id)
    const printed = sceneNodeAttributes(id, graph)
    if (!printed) return { error: `${layer.type} nodes have no JSX attributes` }
    const current = new Map(printed.map(({ name, source }) => [name, source]))
    const removed: string[] = []
    const added: string[] = []
    try {
      for (const { name, source } of parseJSXAttributes(attributes)) {
        const old = current.get(name)
        if (old === source) continue
        if (old !== undefined) removed.push(old)
        added.push(source)
      }
    } catch (error) {
      return { error: messageOf(error) }
    }
    if (added.length === 0) return { diff: null, message: 'No changes' }
    const edits: TreeEdit[] = [{ kind: 'update', path: `/${layer.name}`, id, removed, added }]
    // Checked the way diff_apply would, so an invalid value is reported here.
    const [{ result }] = checkEdits(graph, edits, false)
    return result.error ? { error: result.error } : { diff: printPatch(edits) }
  }
})

export const diffApply = defineTool({
  name: 'diff_apply',
  description:
    "Apply a patch from diff_create, diff_show, or diff_changes. Each node must still have the patch's old values unless force is set, and nothing changes unless every hunk applies. Use dryRun to check first.",
  execution: { kind: 'async', mutation: 'document' },
  input: v.strictObject({
    patch: v.pipe(
      v.string(),
      v.description('Patch text from diff_create, diff_show, or diff_changes')
    ),
    dryRun: v.optional(
      v.pipe(v.boolean(), v.description('Check and report changes without applying')),
      false
    ),
    force: v.optional(
      v.pipe(v.boolean(), v.description('Apply even when current values differ from the patch')),
      false
    )
  }),
  execute: async (figma, { patch, dryRun, force }) => {
    let edits: TreeEdit[]
    try {
      edits = parsePatch(patch)
    } catch (error) {
      return { error: messageOf(error) }
    }
    if (edits.length === 0) return { error: 'No hunks found' }
    const results = await applyEdits(figma, edits, { dryRun, force })
    const { failed = 0, unchanged = 0 } = countBy(results, ({ status }) => status) as Partial<
      Record<string, number>
    >
    if (failed > 0 && !dryRun)
      return { error: 'Patch does not apply', results: results.filter(({ error }) => error) }
    return { dryRun, applied: results.length - failed - unchanged, failed, results }
  }
})
