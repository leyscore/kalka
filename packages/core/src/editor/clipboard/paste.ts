import {
  CommittedGraphEventError,
  cycleSafeParent,
  releaseCopiedSlots,
  renewCopiedProperties,
  type CommentThread,
  type SceneNode
} from '@kalka/scene-graph'
import { getNodeLocalMatrix } from '@kalka/scene-graph/coordinate'
import type { Vector } from '@kalka/scene-graph/primitives'

import { parseFigmaClipboard, parseKalkaClipboard } from '#core/clipboard'
import { prepareClipboardImport } from '#core/clipboard/fig-import'
import { prepareSlotEdits } from '#core/editor/components/slots'
import type { EditorContext } from '#core/editor/types'
import { computeAllLayouts } from '#core/layout'

import { importClipboardDependenciesWithUndo } from './dependencies'
import { pasteLayerHandoff } from './handoff'
import { createdLayers, recordPaste, type CreatedLayers } from './history'
import { createCopiedTree, withoutOwnCode, linkCopies } from './paste/create'
import { fetchFigmaImages } from './paste/images'
import { replaceableSelection, replaceLayers } from './paste/replace'
import { pastedComponentIds, requestedPasteTarget, resolvePasteTarget } from './paste/target'
import type { createClipboardPlacementActions } from './placement'
import type { ClipboardNodeTree, ClipboardSnapshot } from './snapshot'

export interface PasteOptions {
  /** Paste to replace: the pasted layers take the place of the selected ones. */
  replaceSelection?: boolean
}

type FigmaClipboard = NonNullable<Awaited<ReturnType<typeof parseFigmaClipboard>>>

/** Layers copied in Kalka, with what comes along with them. */
interface CopiedLayers {
  nodes: ClipboardNodeTree[]
  images: ReadonlyMap<string, Uint8Array>
  /** The components they use that this document lacks. */
  components?: ClipboardNodeTree[]
  handoff?: readonly CommentThread[]
}

export function createPasteActions(
  ctx: EditorContext,
  placement: ReturnType<typeof createClipboardPlacementActions>,
  loadFontsForNodes: (ids: string[]) => Promise<unknown>
) {
  /**
   * Ends a paste: its layers take the place of `targets`, or go where `place` puts them, then are
   * laid out, selected and recorded.
   */
  function settle(
    created: readonly string[],
    targets: readonly SceneNode[],
    place: () => void,
    layers?: CreatedLayers
  ) {
    const selectedBefore = new Set(ctx.state.selectedIds)
    const replaced = targets.length > 0 ? replaceLayers(ctx, created, targets) : undefined
    if (!replaced) place()
    computeAllLayouts(ctx.graph, ctx.state.currentPageId)
    ctx.setSelectedIds(new Set(created))
    const label = replaced ? 'Paste to replace' : 'Paste'
    recordPaste(ctx, { label, created, selectedBefore, layers, replaced })
  }

  /** Makes the components pasted instances need on the current page, as a step of their own. */
  function createComponents(components: ClipboardNodeTree[], made: Map<string, string>) {
    const { currentPageId } = ctx.state
    const ids = components.map((tree) => createCopiedTree(ctx.graph, tree, currentPageId, made))
    return createdLayers(ctx, ids)
  }

  /** Pastes layers copied in Kalka; none when they would go into the locked part of an instance. */
  function pasteCopied(copied: CopiedLayers, cursor: Vector | undefined, options: PasteOptions) {
    const { nodes, images, components = [], handoff } = copied
    const targets = options.replaceSelection ? replaceableSelection(ctx) : []
    for (const [hash, bytes] of images) ctx.graph.images.set(hash, bytes)

    const sources = nodes.map((node) => node.parentId)
    const replacedParent = targets.at(0)?.parentId ?? null
    const { requestedTarget, returningTo } = requestedPasteTarget(
      ctx,
      sources,
      replacedParent,
      cursor !== undefined
    )
    const used = pastedComponentIds(ctx.graph, [...nodes, ...components])
    const parentId = cycleSafeParent(ctx.graph, requestedTarget, used)
    if (!prepareSlotEdits(ctx, [parentId])) return []

    const made = new Map<string, string>()
    const dependencies = createComponents(components, made)
    const isOnPage = ctx.graph.getNode(parentId)?.type === 'CANVAS'
    const trees = isOnPage ? nodes : nodes.map(withoutOwnCode)
    const created = trees.map((tree) => createCopiedTree(ctx.graph, tree, parentId, made))
    linkCopies(ctx.graph, made)
    const roots = [...components, ...nodes].flatMap(({ id }) => made.get(id) ?? [])
    renewCopiedProperties(ctx.graph, roots)
    for (const id of created) releaseCopiedSlots(ctx.graph, id)
    // A component can have changed since the copy. Clipboard HTML does not say which document the
    // components are from, so it may name an unrelated one here.
    if (copied.components) for (const id of made.values()) ctx.graph.syncInstance(id)
    if (components.length > 0) {
      dependencies.capture()
      const { redo, undo } = dependencies
      ctx.undo.push({ label: 'Import component dependencies', forward: redo, inverse: undo })
    }
    if (created.length === 0) return created
    // Undone before the layers it is on, in the same step as the paste.
    pasteLayerHandoff(ctx.graph, ctx.undo, handoff, made)

    settle(created, targets, () => {
      if (cursor) placement.centerNodesAtCanvasPoint(created, parentId, cursor)
      else if (returningTo === parentId) placement.placeReturned(created, parentId)
      else placement.placePasted(created, sources.at(0) ?? undefined, parentId, requestedTarget)
    })
    return created
  }

  /** Pastes a Figma copy; null when nothing went in. */
  function pasteFigma(figma: FigmaClipboard, cursor: Vector | undefined, options: PasteOptions) {
    const targets = options.replaceSelection ? replaceableSelection(ctx) : []
    const parentId = targets.at(0)?.parentId ?? resolvePasteTarget(ctx)
    if (!prepareSlotEdits(ctx, [parentId])) return null
    const layers = prepareClipboardImport(figma, { graph: ctx.graph, parentId })
    let listenerError: CommittedGraphEventError | undefined
    try {
      layers.commit()
    } catch (error) {
      // The layers are in; what failed is something that listens to the document.
      if (!(error instanceof CommittedGraphEventError)) throw error
      listenerError = error
    }
    const created = layers.plan.rootIds
    if (created.length === 0) return null

    if (targets.length > 0) {
      // The clipboard holds each layer as drawn on its canvas, and the import keeps that as the
      // layer's transform in the frame it goes into: turn it back, as Figma does.
      const drawn = created.flatMap((id) => {
        const layer = ctx.graph.getNode(id)
        return layer ? [getNodeLocalMatrix(layer)] : []
      })
      placement.keepCanvasTransforms(created, drawn)
    }
    const place = () => placement.placeForeignPaste(created, parentId, cursor)
    settle(created, targets, place, layers)
    return { created, listenerError }
  }

  /** Pastes a copy made in this app, with the styles, variables and components it uses. */
  async function pasteSnapshot(
    snapshot: ClipboardSnapshot,
    cursor?: Vector,
    options: PasteOptions = {}
  ) {
    // Copy properties writes layers for Paste properties only, as in Figma.
    if (snapshot.properties) return
    const created = ctx.undo.runBatch('Paste', () => {
      const { handoff, needs } = snapshot
      const layers = importClipboardDependenciesWithUndo(ctx, snapshot)
      return pasteCopied({ ...layers, images: needs.images, handoff }, cursor, options)
    })
    await loadFontsForNodes(created)
  }

  /** Pastes layers from clipboard HTML, written by Kalka or by Figma. */
  async function pasteFromHTML(html: string, cursor?: Vector, options: PasteOptions = {}) {
    const kalka = parseKalkaClipboard(html)
    if (kalka) {
      const created = ctx.undo.runBatch('Paste', () => pasteCopied(kalka, cursor, options))
      await loadFontsForNodes(created)
      return
    }
    const figma = await parseFigmaClipboard(html)
    if (!figma || figma.assetType === 'STYLE_PROPERTIES') return
    const pasted = ctx.undo.runBatch('Paste', () => pasteFigma(figma, cursor, options))
    if (!pasted) return
    if (pasted.listenerError) throw pasted.listenerError
    await Promise.all([
      fetchFigmaImages(ctx, figma.meta.fileKey, pasted.created),
      loadFontsForNodes(pasted.created)
    ])
    ctx.requestRender()
  }

  return { pasteSnapshot, pasteFromHTML }
}
