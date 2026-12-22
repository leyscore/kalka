import { pick, uniq } from 'es-toolkit'

import { readIcon, type SceneNode } from '@kalka/scene-graph'
import { BLACK } from '@kalka/scene-graph/constants'
import type { Color, Vector } from '@kalka/scene-graph/primitives'

import { resolvePasteTarget } from '#core/editor/clipboard/paste/target'
import { acceptingParent } from '#core/editor/components/slots'
import { restoreSubtree, snapshotSubtree } from '#core/editor/history/subtree'
import type { EditorContext } from '#core/editor/types'
import { pushCreatedSubtreesUndo } from '#core/editor/undo'
import { viewCenter } from '#core/editor/viewport/center'
import { matchIconSet } from '#core/icons/match'
import { detachIcon, placeIcon, recolorIcon, swapIcon } from '#core/icons/render'
import type { IconData } from '#core/icons/types'

/** The size a picked icon is placed at, as Iconify sets draw them. */
const ICON_SIZE = 24

const PAINTS = ['fills', 'strokes'] as const

/** The size an icon's glyph is drawn at in its frame. */
const sizeOf = ({ width, height }: SceneNode) => Math.min(width, height)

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

  /** Runs `change` on icons as one undo step that puts back every layer they had. */
  function changeIcons(label: string, frameIds: readonly string[], change: () => void): void {
    const icons = frameIds.flatMap((id) => {
      const parentId = ctx.graph.getNode(id)?.parentId
      const parent = parentId ? ctx.graph.getNode(parentId) : undefined
      if (!parent) return []
      const index = parent.childIds.indexOf(id)
      return [{ id, parentId: parent.id, index, before: snapshotSubtree(ctx.graph, id) }]
    })
    if (icons.length === 0) return
    change()
    const drawn = icons.map((icon) => ({ ...icon, after: snapshotSubtree(ctx.graph, icon.id) }))
    const show = (state: 'before' | 'after') => () => {
      for (const { id, parentId, index, [state]: layers } of drawn) {
        const frame = layers.get(id)
        if (!frame) continue
        if (ctx.graph.getNode(id)) ctx.graph.deleteNode(id)
        restoreSubtree(ctx.graph, frame, parentId, layers)
        if (index !== -1) ctx.graph.insertChildAt(id, parentId, index)
      }
      ctx.requestRender()
    }
    ctx.undo.push({ label, forward: show('after'), inverse: show('before') })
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
    const { graph } = ctx
    const icon = await fetchIcon(name, ICON_SIZE)
    // Opening another document while the icon loaded leaves nothing to insert it into.
    if (ctx.graph !== graph) return null
    const center = viewCenter(ctx)
    const parentId = insertionParent(center)
    const middle = middleOfParent(parentId, center)
    const selected = new Set(ctx.state.selectedIds)
    const { id } = placeIcon(graph, parentId, icon, {
      size: ICON_SIZE,
      color,
      overrides: {
        x: Math.round(middle.x - ICON_SIZE / 2),
        y: Math.round(middle.y - ICON_SIZE / 2)
      }
    })
    pushCreatedSubtreesUndo(ctx, 'Insert icon', [id], selected)
    ctx.setSelectedIds(new Set([id]))
    ctx.requestRender()
    return id
  }

  /** Where in its parent an icon is centered: on `center` when that is inside, or in the middle. */
  function middleOfParent(parentId: string, center: Vector): Vector {
    const parent = ctx.graph.getNode(parentId)
    if (!parent || parent.type === 'CANVAS') return center
    const { width, height } = parent
    const origin = ctx.graph.getAbsolutePosition(parentId)
    const x = center.x - origin.x
    const y = center.y - origin.y
    const inside = x >= 0 && x <= width && y >= 0 && y <= height
    return inside ? { x, y } : { x: width / 2, y: height / 2 }
  }

  /** Draws the icon `name` fresh in the icon `frameId`, as one step called `label`. */
  async function drawIcon(label: string, frameId: string, name: string) {
    const { graph } = ctx
    const frame = graph.getNode(frameId)
    if (!frame || !readIcon(frame)) return
    const icon = await fetchIcon(name, sizeOf(frame))
    // The document or the frame may have been replaced while the icon loaded.
    if (ctx.graph !== graph || graph.getNode(frameId) !== frame) return
    changeIcons(label, [frameId], () => swapIcon(graph, frameId, icon))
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
    const { graph } = ctx
    const icons = iconsWithin(rootIds).flatMap((frame) => {
      const name = readIcon(frame)?.name
      if (!name || name.split(':')[0] === prefix) return []
      return [{ frame, name, size: sizeOf(frame) }]
    })
    if (icons.length === 0) return { swapped: 0, missing: [] }
    const matches = await matchIconSet(ctx.icons, uniq(icons.map(({ name }) => name)), prefix)
    const wanted = uniq([...matches.values()])
    const drawings = new Map(
      await Promise.all(
        uniq(icons.map(({ size }) => size)).map(
          async (size) => [size, await ctx.icons.icons(wanted, size)] as const
        )
      )
    )
    // The document may have been replaced while the icons loaded.
    if (ctx.graph !== graph) return { swapped: 0, missing: [] }
    const missing = new Set<string>()
    const swaps = new Map<string, IconData>()
    for (const { frame, name, size } of icons) {
      const drawing = drawings.get(size)?.get(matches.get(name) ?? '')
      if (drawing?.paths.length && graph.getNode(frame.id) === frame) swaps.set(frame.id, drawing)
      else missing.add(name)
    }
    changeIcons('Swap icon set', [...swaps.keys()], () => {
      for (const [id, drawing] of swaps) swapIcon(graph, id, drawing)
    })
    return { swapped: swaps.size, missing: [...missing] }
  }

  /** Makes the icon `frameId` plain artwork that keeps its paths; see `detachIcon`. */
  function detachIconFrame(frameId: string) {
    const frame = ctx.graph.getNode(frameId)
    if (!frame || !readIcon(frame)) return
    changeIcons('Detach icon', [frameId], () => detachIcon(ctx.graph, frameId))
  }

  /**
   * Sets the color of the icon `frameId`'s tinted paths. Only their paints are recorded, so a
   * color drag batched into one step stays cheap.
   */
  function setIconColor(frameId: string, color: Color) {
    const paints = () =>
      ctx.graph.getChildren(frameId).map((path) => [path.id, pick(path, PAINTS)] as const)
    const write = (painted: ReturnType<typeof paints>) => () => {
      for (const [id, changes] of painted) ctx.graph.updateNode(id, changes)
      ctx.requestRender()
    }
    const before = paints()
    recolorIcon(ctx.graph, frameId, color)
    ctx.undo.push({
      label: 'Change icon color',
      forward: write(paints()),
      inverse: write(before)
    })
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
