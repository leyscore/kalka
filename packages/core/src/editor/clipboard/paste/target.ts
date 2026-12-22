import { uniq } from 'es-toolkit'

import type { SceneGraph } from '@kalka/scene-graph'
import { CONTAINER_TYPES } from '@kalka/scene-graph/node-defaults'

import type { ClipboardNodeTree } from '#core/editor/clipboard/snapshot'
import { acceptingParent } from '#core/editor/components/slots'
import { isClosedElement } from '#core/editor/page-elements/containers'
import { drawingHolding } from '#core/editor/page-elements/drawings'
import type { EditorContext } from '#core/editor/types'
import { findPageId } from '#core/io/subgraph'

/**
 * The layer that takes what is pasted or dropped. Paste to replace goes elsewhere, beside the layer
 * it replaces. In an instance, only a slot qualifies.
 */
export function resolvePasteTarget(ctx: Pick<EditorContext, 'graph' | 'state'>): string {
  return acceptingParent(ctx, pasteTargetCandidate(ctx))
}

/** The container being worked in, else the one selected, else the one the selected layer is in. */
function pasteTargetCandidate({ graph, state }: Pick<EditorContext, 'graph' | 'state'>): string {
  if (state.enteredContainerId) return state.enteredContainerId
  const [id, ...others] = state.selectedIds
  const selected = id && others.length === 0 ? graph.getNode(id) : undefined
  const holdsLayers = selected?.type !== 'CANVAS' && CONTAINER_TYPES.has(selected?.type ?? 'TEXT')
  return (holdsLayers ? selected?.id : selected?.parentId) ?? state.currentPageId
}

/** Whether layers copied out of `sourceIds` go back into the SVG that draws the layer `id`. */
function comeFromDrawing(
  graph: SceneGraph,
  id: string,
  sourceIds: readonly (string | null)[]
): boolean {
  const drawing = drawingHolding(graph, id)
  if (!drawing || sourceIds.length === 0) return false
  // A closed element in the SVG, such as a `<use>`, takes nothing.
  if (id !== drawing.id && isClosedElement(graph, id, graph.getNode(id)?.childIds)) return false
  return sourceIds.every((source) => drawingHolding(graph, source)?.id === drawing.id)
}

/**
 * Where a paste with nothing selected goes, as Figma pastes it: back into the frame or section
 * the layers were copied out of, while it still exists on this page and takes layers. Null for
 * top-level layers, layers from several places, or a parent that is gone.
 */
export function sourcePasteTarget(
  ctx: Pick<EditorContext, 'graph' | 'state'>,
  sourceIds: readonly (string | null)[]
): string | null {
  const [id, ...rest] = sourceIds
  if (!id || rest.some((other) => other !== id)) return null
  if (ctx.state.selectedIds.size > 0 || ctx.state.enteredContainerId) return null
  const node = ctx.graph.getNode(id)
  if (!node || node.type === 'CANVAS' || findPageId(ctx.graph, id) !== ctx.state.currentPageId) {
    return null
  }
  const isAccepted = acceptingParent(ctx, id) === id || comeFromDrawing(ctx.graph, id, sourceIds)
  return isAccepted ? id : null
}

/**
 * Where a paste goes before cycles are checked: a replaced layer's parent, the frame a paste with
 * nothing selected came from (`returningTo`), or the selection's paste target.
 */
export function requestedPasteTarget(
  ctx: Pick<EditorContext, 'graph' | 'state'>,
  sourceIds: readonly (string | null)[],
  replacedParentId: string | null,
  atCursor: boolean
): { requestedTarget: string; returningTo: string | null } {
  const returningTo = replacedParentId || atCursor ? null : sourcePasteTarget(ctx, sourceIds)
  const candidate = pasteTargetCandidate(ctx)
  const isInDrawing = comeFromDrawing(ctx.graph, candidate, sourceIds)
  return {
    requestedTarget:
      replacedParentId ?? returningTo ?? (isInDrawing ? candidate : resolvePasteTarget(ctx)),
    returningTo
  }
}

/** The document's components that pasted instances follow; those pasted with them are new ones. */
export function pastedComponentIds(
  graph: SceneGraph,
  trees: readonly ClipboardNodeTree[]
): string[] {
  const layers = [...trees]
  // Grows as it is read: each layer adds the ones inside it.
  for (const { children } of layers) layers.push(...(children ?? []))
  const pasted = new Set(layers.map(({ id }) => id))
  const followed = layers.flatMap(({ type, componentId }) =>
    type === 'INSTANCE' && componentId && !pasted.has(componentId) ? [componentId] : []
  )
  return uniq(followed).filter((id) => graph.getNode(id)?.type === 'COMPONENT')
}
