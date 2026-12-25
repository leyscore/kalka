import {
  linkableScreenOf,
  linkableScreens,
  linkedWith,
  screenArrow,
  screenArrowChanges,
  screenArrows,
  type NewScreenArrow,
  type SceneNode,
  type ScreenArrow
} from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

/**
 * The arrows between the screens of the page shown, each change one undo step. They say how a site
 * fits together, and stay on the canvas: clicks go by the prototype's interactions instead.
 */
export function createScreenArrowActions(ctx: EditorContext) {
  const arrowsShown = () => screenArrows(ctx.graph, ctx.state.currentPageId)

  /** Changes the arrows only, so the page's layers are not laid out again. */
  function write(arrows: readonly ScreenArrow[], label: string) {
    const { graph, state } = ctx
    const pageId = state.currentPageId
    const before = { pluginData: graph.getNode(pageId)?.pluginData ?? [] }
    const after = screenArrowChanges(graph, pageId, arrows)
    const apply = (changes: typeof before) => () => {
      ctx.graph.updateNode(pageId, changes)
      ctx.requestRender()
    }
    ctx.undo.execute({ label, forward: apply(after), inverse: apply(before) })
  }

  /** Whether a screen takes a point: anywhere in its box, since an empty one has nothing to hit. */
  function isScreenAt({ id, visible }: SceneNode, x: number, y: number): boolean {
    if (!visible) return false
    const box = ctx.graph.getAbsoluteBounds(id)
    return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
  }

  /** The screen under a point of the canvas that an arrow can leave or reach. */
  function linkableScreenAt(x: number, y: number): string | null {
    const { graph, state } = ctx
    const hit = graph.hitTestDeep({ x, y }, { scopeId: state.currentPageId })
    const drawn = hit && linkableScreenOf(graph, hit.id)
    if (drawn) return drawn.id
    const screens = [...linkableScreens(graph, state.currentPageId).values()]
    return screens.findLast((screen) => isScreenAt(screen, x, y))?.id ?? null
  }

  /** Links two screens, and returns the arrow between them, which may have been there already. */
  function linkScreens(added: NewScreenArrow): ScreenArrow | null {
    const screens = linkableScreens(ctx.graph, ctx.state.currentPageId)
    if (added.from === added.to || !screens.has(added.from) || !screens.has(added.to)) return null
    const before = arrowsShown()
    const after = linkedWith(before, added)
    if (after.length > before.length) write(after, 'Link screens')
    return after.find(({ from, to }) => from === added.from && to === added.to) ?? null
  }

  /** Picks an arrow, which takes the selection from the layers, or none. */
  function pickScreenArrow(id: string | null) {
    if (id) ctx.setSelectedIds(new Set())
    if ((ctx.state.pickedScreenArrow ?? null) === id) return
    ctx.state.pickedScreenArrow = id
    ctx.requestRepaint()
  }

  function setScreenArrowLabel(id: string, label: string) {
    const before = arrowsShown()
    const renamed = before.find((arrow) => arrow.id === id)
    if (!renamed) return
    const after = screenArrow({ ...renamed, label })
    if (after.label === renamed.label) return
    write(
      before.map((arrow) => (arrow === renamed ? after : arrow)),
      'Label screen arrow'
    )
  }

  /** Removes the picked arrow, as Delete does; false when none is picked. */
  function deletePickedScreenArrow(): boolean {
    const { pickedScreenArrow } = ctx.state
    if (!pickedScreenArrow) return false
    pickScreenArrow(null)
    const before = arrowsShown()
    const after = before.filter(({ id }) => id !== pickedScreenArrow)
    if (after.length === before.length) return false
    write(after, 'Delete screen arrow')
    return true
  }

  return {
    linkableScreenAt,
    linkScreens,
    pickScreenArrow,
    setScreenArrowLabel,
    deletePickedScreenArrow
  }
}
