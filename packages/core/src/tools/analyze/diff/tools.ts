import { countBy } from 'es-toolkit/array'
import * as v from 'valibot'

import { parseJSXAttributes, sceneNodeAttributes } from '@kalka/design-jsx'

import { flag, nodeComparisonInput, number, text } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

import { applyEdits } from './apply'
import { checkEdits, messageOf } from './check'
import { treeEdits, type TreeEdit } from './edits'
import { parsePatch, printPatch } from './patch'
import { patchResult } from './result'

const DEFAULT_DEPTH = 10

const notFound = (id: string) => ({ error: `Node "${id}" not found` })

export const diffCreate = defineTool({
  name: 'diff_create',
  description:
    'Write the patch that would make one layer, and all inside it, the same as another: JSX attributes to change, and children to move, add or remove. Children with the same name are taken for the same one. diff_apply carries the patch out on the first layer.',
  execution: RUN.read,
  input: v.strictObject({
    ...nodeComparisonInput.entries,
    depth: v.optional(
      number(`Levels of children to compare (default: ${DEFAULT_DEPTH})`, { integer: true, min: 0 })
    )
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
    'Try JSX attributes on a layer without touching it: the answer is the patch that would set them, ready for diff_apply.',
  execution: RUN.read,
  input: v.strictObject({
    id: text('The layer to try them on, by ID'),
    attributes: text(
      'Attributes under the names get_jsx uses, such as opacity={0.5} w={200} bg="#FF0000"'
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
    'Carry out a patch written by diff_create, diff_show or diff_changes, whole or not at all: one hunk that does not fit, for instance because a layer no longer has the old values, leaves the document as it was. dryRun tells in advance.',
  execution: RUN.editAsync,
  input: v.strictObject({
    patch: text('The patch, as diff_create, diff_show or diff_changes wrote it'),
    dryRun: v.optional(flag('Only report what the patch would do'), false),
    force: v.optional(flag('Overwrite values that changed since the patch was written'), false)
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
