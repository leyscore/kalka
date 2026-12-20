import { uniq } from 'es-toolkit'

import { readIcon, type SceneNode } from '@kalka/scene-graph'
import { BLACK } from '@kalka/scene-graph/constants'
import type { Color, Vector } from '@kalka/scene-graph/primitives'

import { resolvePasteTarget } from '#core/editor/clipboard/paste/target'
import { acceptingParent } from '#core/editor/components/slots'
import { restoreSubtree, snapshotSubtree } from '#core/editor/history/subtree'
import type { EditorContext } from '#core/editor/types'
import { pushCreatedSubtreesUndo } from '#core/editor/undo'
import { matchIconSet } from '#core/icons/match'
import { detachIcon, placeIcon, recolorIcon, swapIcon } from '#core/icons/render'
import type { IconData } from '#core/icons/types'

/** The size a picked icon is placed at, as Iconify sets draw them. */
const ICON_SIZE = 24

/**
 * Icon commands: insert, swap, and recolor, each one undo step. An icon is a frame of paths,
 * so inserting and swapping record the frame's whole subtree and swap between the copies.
 */
export function createIconActions(ctx: EditorContext) {
  async function fetchIcon(name: string, size: number): Promise<IconData> {
    const icon = (await ctx.icons.icons([name], size)).get(name)
    if (!icon || icon.paths.length === 0) throw new Error(`Icon "${name}" not found`)
    return icon
  }

  /** Runs `change` on the icon `frameId`, undoably, putting back the subtree it had before. */
  function changeIcon(label: string, frameId: string, change: () => void): void {
    changeIcons(label, [frameId], change)
  }

  /** Runs `change` on the icons `frameIds` as one undo step that puts back their subtrees. */
  function changeIcons(label: string, frameIds: readonly string[], change: () => void): void {
    const places = frameIds.flatMap((frameId) => {
      const parentId = ctx.graph.getNode(frameId)?.parentId
      if (!parentId) return []
      const index = ctx.graph.getNode(parentId)?.childIds.indexOf(frameId) ?? -1
      return [{ frameId, parentId, index, before: snapshotSubtree(ctx.graph, frameId) }]
    })
    if (places.length === 0) return
    change()
    const after = places.map((place) => snapshotSubtree(ctx.graph, place.frameId))
    const show = (snapshots: Map<string, SceneNode>[]) => () => {
      places.forEach(({ frameId, parentId, index }, at) => {
        const snapshot = snapshots[at]
        const root = snapshot.get(frameId)
        if (!root) return
        if (ctx.graph.getNode(frameId)) ctx.graph.deleteNode(frameId)
        restoreSubtree(ctx.graph, root, parentId, snapshot)
        if (index !== -1) ctx.graph.insertChildAt(frameId, parentId, index)
      })
      ctx.requestRender()
    }
    ctx.undo.push({
      label,
      forward: show(after),
      inverse: show(places.map((place) => place.before))
    })
    ctx.requestRender()
  }

  /**
   * The frame a new icon goes into, as Figma inserts: the selected frame, or the frame holding
   * the selected layer, else the frame under the middle of the view, else the page. An icon is
   * a frame of paths, but a selected icon takes no other icon.
   */
  function insertionParent(center: Vector): string {
    const pageId = ctx.state.currentPageId
    if (ctx.state.enteredContainerId || ctx.state.selectedIds.size > 0) {
      const target = ctx.graph.getNode(resolvePasteTarget(ctx))
      if (!target) return pageId
      return readIcon(target) ? acceptingParent(ctx, target.parentId ?? pageId) : target.id
    }
    const under = ctx.graph.hitTestDropTarget(center.x, center.y, new Set(), pageId)
    return under ? acceptingParent(ctx, under.id) : pageId
  }

  /**
   * Places the icon `name` in the frame it goes into (see `insertionParent`), at the middle of the
   * view when that lies inside the frame and at the frame's middle otherwise, and selects it;
   * null when the document was replaced while the icon loaded.
   */
  async function insertIcon(name: string, color: Color = BLACK): Promise<string | null> {
    const graph = ctx.graph
    const icon = await fetchIcon(name, ICON_SIZE)
    // Opening another document while the icon loaded leaves nothing to insert it into.
    if (ctx.graph !== graph) return null
    const { width, height } = ctx.getViewportSize()
    const center = {
      x: (width / 2 - ctx.state.panX) / ctx.state.zoom,
      y: (height / 2 - ctx.state.panY) / ctx.state.zoom
    }
    const parentId = insertionParent(center)
    const parent = ctx.graph.getNode(parentId)
    let x = center.x - ICON_SIZE / 2
    let y = center.y - ICON_SIZE / 2
    if (parent && parent.type !== 'CANVAS') {
      const origin = ctx.graph.getAbsolutePosition(parentId)
      const inside =
        center.x >= origin.x &&
        center.x <= origin.x + parent.width &&
        center.y >= origin.y &&
        center.y <= origin.y + parent.height
      x = inside ? center.x - origin.x - ICON_SIZE / 2 : (parent.width - ICON_SIZE) / 2
      y = inside ? center.y - origin.y - ICON_SIZE / 2 : (parent.height - ICON_SIZE) / 2
    }
    const previousSelection = new Set(ctx.state.selectedIds)
    const frame = placeIcon(ctx.graph, parentId, icon, {
      size: ICON_SIZE,
      color,
      overrides: { x: Math.round(x), y: Math.round(y) }
    })
    pushCreatedSubtreesUndo(ctx, 'Insert icon', [frame.id], previousSelection)
    ctx.setSelectedIds(new Set([frame.id]))
    ctx.requestRender()
    return frame.id
  }

  /** Draws the icon `name` fresh in the icon `frameId`, as one step called `label`. */
  async function drawIcon(label: string, frameId: string, name: string) {
    const graph = ctx.graph
    const frame = graph.getNode(frameId)
    if (!frame || !readIcon(frame)) return
    const icon = await fetchIcon(name, Math.min(frame.width, frame.height))
    // The document or the frame may have been replaced while the icon loaded.
    if (ctx.graph !== graph || graph.getNode(frameId) !== frame) return
    changeIcon(label, frameId, () => swapIcon(graph, frameId, icon))
  }

  /** Draws the icon `name` in the icon `frameId`, keeping its size, position, and color. */
  async function swapIconGlyph(frameId: string, name: string) {
    await drawIcon('Swap icon', frameId, name)
  }

  /** Draws the icon `frameId` was placed as afresh, undoing edits to its paths. */
  async function resetIcon(frameId: string) {
    const frame = ctx.graph.getNode(frameId)
    const icon = frame && readIcon(frame)
    if (icon) await drawIcon('Reset icon', frameId, icon.name)
  }

  /** The icons inside `rootIds`, the roots included, each once. */
  function iconsWithin(rootIds: readonly string[]): SceneNode[] {
    const found = new Map<string, SceneNode>()
    const visit = (id: string) => {
      const node = ctx.graph.getNode(id)
      if (!node || found.has(id)) return
      // An icon is a frame of paths; nothing inside it is another icon.
      if (readIcon(node)) found.set(id, node)
      else for (const childId of node.childIds) visit(childId)
    }
    for (const id of rootIds) visit(id)
    return [...found.values()]
  }

  /**
   * Redraws every icon inside `rootIds` from the set `prefix`, such as Lucide icons as Phosphor
   * ones, keeping each icon's size, position, and color, as one undo step. Icons the set has no
   * counterpart for stay as they are and are named in `missing`.
   */
  async function swapIconSet(
    rootIds: readonly string[],
    prefix: string
  ): Promise<{ swapped: number; missing: string[] }> {
    const graph = ctx.graph
    const frames = iconsWithin(rootIds).filter(
      (frame) => readIcon(frame)?.name.split(':')[0] !== prefix
    )
    const names = uniq(frames.flatMap((frame) => readIcon(frame)?.name ?? []))
    if (names.length === 0) return { swapped: 0, missing: [] }
    const matches = await matchIconSet(ctx.icons, names, prefix)
    const sizes = uniq(frames.map((frame) => Math.min(frame.width, frame.height)))
    const drawn = new Map<number, Map<string, IconData>>()
    await Promise.all(
      sizes.map(async (size) => {
        drawn.set(size, await ctx.icons.icons(uniq([...matches.values()]), size))
      })
    )
    // The document may have been replaced while the icons loaded.
    if (ctx.graph !== graph) return { swapped: 0, missing: [] }
    const plan = frames.flatMap((frame) => {
      const name = readIcon(frame)?.name
      const target = name ? matches.get(name) : undefined
      const icon = target ? drawn.get(Math.min(frame.width, frame.height))?.get(target) : undefined
      return icon && icon.paths.length > 0 && graph.getNode(frame.id) === frame
        ? [{ frameId: frame.id, icon }]
        : []
    })
    const swappedIds = new Set(plan.map((step) => step.frameId))
    changeIcons(
      'Swap icon set',
      plan.map((step) => step.frameId),
      () => {
        for (const { frameId, icon } of plan) swapIcon(graph, frameId, icon)
      }
    )
    const missing = uniq(
      frames.flatMap((frame) => (swappedIds.has(frame.id) ? [] : (readIcon(frame)?.name ?? [])))
    )
    return { swapped: plan.length, missing }
  }

  /** Makes the icon `frameId` plain artwork that keeps its paths; see `detachIcon`. */
  function detachIconFrame(frameId: string) {
    const frame = ctx.graph.getNode(frameId)
    if (!frame || !readIcon(frame)) return
    changeIcon('Detach icon', frameId, () => detachIcon(ctx.graph, frameId))
  }

  /**
   * Sets the color of the icon `frameId`'s tinted paths. Only their paints are recorded, so a
   * color drag batched into one step stays cheap.
   */
  function setIconColor(frameId: string, color: Color) {
    const paints = () =>
      ctx.graph.getChildren(frameId).map(({ id, fills, strokes }) => ({ id, fills, strokes }))
    const before = paints()
    recolorIcon(ctx.graph, frameId, color)
    const after = paints()
    const apply = (state: typeof before) => () => {
      for (const { id, ...rest } of state) ctx.graph.updateNode(id, rest)
      ctx.requestRender()
    }
    ctx.undo.push({ label: 'Change icon color', forward: apply(after), inverse: apply(before) })
    ctx.requestRender()
  }

  return {
    /** Where the editor's icons come from, for pickers to search and preview. */
    iconProvider: ctx.icons,
    insertIcon,
    swapIconGlyph,
    swapIconSet,
    resetIcon,
    detachIcon: detachIconFrame,
    setIconColor
  }
}
