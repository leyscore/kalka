import { groupBy, sortBy } from 'es-toolkit/array'

import { recordInstanceOverride, type SceneGraph } from '@kalka/scene-graph'

import type { FigmaAPI } from '#core/figma-api'

import {
  checkEdits,
  messageOf,
  type CheckedEdit,
  type PatchedLayer,
  type LayerUpdate,
  type Placement
} from './check'
import type { TreeEdit } from './edits'

export interface ApplyOptions {
  /** Check the edits and stop there. */
  dryRun: boolean
  /** Overwrite values that changed since the patch was made. */
  force: boolean
}

function updateLayer(graph: SceneGraph, id: string, { fields, bind, unbind }: LayerUpdate): void {
  graph.updateNode(id, fields)
  recordInstanceOverride(graph, id, Object.keys(fields))
  for (const field of unbind) graph.unbindVariable(id, field)
  for (const [field, variableId] of bind) graph.bindVariable(id, field, variableId)
}

/**
 * Renders the additions, which can still fail, for example on an icon that cannot be fetched.
 * Then the layers rendered so far are deleted, the failed edit says why, and this is false.
 */
async function renderAdditions(figma: FigmaAPI, checked: readonly CheckedEdit[]): Promise<boolean> {
  const { designJSXRenderer } = await import('#core/design-jsx')
  const { renderJSX } = designJSXRenderer(figma.icons)
  const additions = checked.filter(({ placement }) => placement?.jsx !== undefined)
  for (const { result, placement } of additions) {
    if (placement?.jsx === undefined) continue
    try {
      const layers = await renderJSX(figma.graph, placement.jsx, { parentId: placement.parentId })
      placement.ids = layers.map(({ id }) => id)
      result.id = layers[0].id
    } catch (error) {
      const rendered = additions.flatMap((addition) => addition.placement?.ids ?? [])
      for (const id of rendered.toReversed()) figma.graph.deleteNode(id)
      for (const addition of additions) addition.result.id = null
      result.status = 'failed'
      result.error = messageOf(error)
      return false
    }
  }
  return true
}

/**
 * Moves and additions under one parent. Each index is a final one, so the placed children are
 * taken out first, then put in from the lowest index up.
 */
function placeChildren(graph: SceneGraph, parentId: string, placements: Placement[]): void {
  const placed = new Set(placements.flatMap(({ ids }) => ids))
  const children = () => graph.getNode(parentId)?.childIds ?? []
  const wanted = children().filter((id) => !placed.has(id))
  for (const { index, ids } of sortBy(placements, ['index'])) wanted.splice(index, 0, ...ids)
  for (const [index, id] of wanted.entries())
    if (children()[index] !== id) graph.insertChildAt(id, parentId, index)
}

/**
 * Applies a patch's edits, all or none: every edit is checked first, and a dry run stops there.
 * Additions render next, while a failure can still leave the document as it was. Updates go
 * through the JSX renderer's prop handling and write only the fields their attributes move, so
 * IDs, instance links, and other state survive.
 */
export async function applyEdits(
  figma: FigmaAPI,
  edits: readonly TreeEdit[],
  { dryRun, force }: ApplyOptions
): Promise<PatchedLayer[]> {
  const { graph } = figma
  const checked = checkEdits(graph, edits, force)
  const results = checked.map(({ result }) => result)
  const refused = results.some(({ status }) => status === 'failed')
  if (dryRun || refused || !(await renderAdditions(figma, checked))) return results

  for (const { result, update } of checked)
    if (update && result.id && result.status === 'applied') updateLayer(graph, result.id, update)
  for (const { id, status } of results) {
    // A removed ancestor already took the layers inside it.
    if (id && status === 'removed') figma.getNodeById(id)?.remove()
  }
  const placements = checked.flatMap(({ placement }) => placement ?? [])
  for (const [parentId, group] of Object.entries(groupBy(placements, (to) => to.parentId)))
    placeChildren(graph, parentId, group)
  return results
}
