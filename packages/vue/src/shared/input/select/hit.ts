import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

type LayerAt = (cx: number, cy: number) => SceneNode | null

/** What finds the layer under a point, in it or by the name drawn above it. */
export interface HitTestFns {
  hitTestInScope: (cx: number, cy: number, deep: boolean) => SceneNode | null
  isInsideContainerBounds: (cx: number, cy: number, containerId: string) => boolean
  hitTestSectionTitle: LayerAt
  hitTestComponentLabel: LayerAt
  hitTestFrameTitle: LayerAt
}

/** The layer whose name is under a point. Names of components are drawn last, so on top. */
export function layerByName(
  cx: number,
  cy: number,
  fns: Pick<HitTestFns, 'hitTestSectionTitle' | 'hitTestComponentLabel' | 'hitTestFrameTitle'>
): SceneNode | null {
  return (
    fns.hitTestComponentLabel(cx, cy) ??
    fns.hitTestSectionTitle(cx, cy) ??
    fns.hitTestFrameTitle(cx, cy)
  )
}

/**
 * The layer a press selects; `deep` (Cmd or Ctrl held) reaches the deepest layer, as in Figma. A
 * press on nothing in the open group or frame clears the selection, and one outside closes it.
 */
export function resolveHit(
  cx: number,
  cy: number,
  editor: Editor,
  fns: HitTestFns,
  deep = false
): SceneNode | null {
  const hit = layerByName(cx, cy, fns) ?? fns.hitTestInScope(cx, cy, deep)
  const opened = editor.state.enteredContainerId
  if (hit || !opened) return hit
  if (fns.isInsideContainerBounds(cx, cy, opened)) {
    editor.clearSelection()
    return null
  }
  editor.exitContainer()
  const outside = fns.hitTestInScope(cx, cy, deep)
  if (!outside && editor.state.enteredContainerId) editor.exitContainer()
  return outside
}
