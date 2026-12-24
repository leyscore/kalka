import type { Editor } from '@kalka/core/editor'
import { cycleSafeParent, type NodeType, type SceneNode } from '@kalka/scene-graph'

/** Layers that only wrap others: a drag inside one stays in it until it lands on another frame. */
const WRAPPERS: ReadonlySet<NodeType> = new Set(['GROUP', 'BOOLEAN_OPERATION'])

function parentOf(node: SceneNode | undefined, editor: Editor): SceneNode | undefined {
  return node?.parentId ? editor.graph.getNode(node.parentId) : undefined
}

/**
 * The layer that takes what is dropped on `target`, the page when null: an instance only takes
 * layers in a slot. `ids` are the layers dropped, unless they are new.
 */
function acceptingTarget(
  target: SceneNode | null | undefined,
  editor: Editor,
  ids?: readonly string[]
): SceneNode | null {
  const { graph, state } = editor
  const accepting = graph.getNode(editor.acceptingParent(target?.id ?? state.currentPageId, ids))
  const accepts =
    accepting && accepting.type !== 'CANVAS' && editor.acceptsChildren(accepting.id, ids)
  return accepts ? accepting : null
}

/**
 * The target, or its nearest ancestor these layers can go into without a component containing
 * itself; null is the page.
 */
export function cycleSafeTarget(
  target: SceneNode | null,
  ids: readonly string[],
  editor: Editor
): SceneNode | null {
  const safe = target && editor.graph.getNode(cycleSafeParent(editor.graph, target.id, ids))
  return safe && safe.type !== 'CANVAS' ? safe : null
}

/** Picks the container that would receive the dragged layers, or null to leave them on the page. */
export function findMoveDropTarget(
  cx: number,
  cy: number,
  editor: Editor,
  movingIds: ReadonlySet<string> = editor.state.selectedIds
): SceneNode | null {
  const { graph, state } = editor
  const ids = [...movingIds]
  const moving = ids.map((id) => graph.getNode(id))
  // Components go back into the sets they came from, which take nothing else.
  const onlyComponents = moving.length > 0 && moving.every((node) => node?.type === 'COMPONENT')
  const componentSetIds = onlyComponents
    ? new Set(moving.flatMap((node) => node?.parentId ?? []))
    : undefined
  const target = graph.hitTestDropTarget(
    { x: cx, y: cy },
    { scopeId: state.currentPageId, excludeIds: movingIds, componentSetIds }
  )
  if (target?.type !== 'SECTION' && moving.some((node) => node?.type === 'SECTION')) return null
  return cycleSafeTarget(acceptingTarget(target, editor, ids), ids, editor)
}

/** Whether a new layer goes into the one it is drawn over; sections only go into sections. */
function takesDrawnLayer(target: SceneNode, type: NodeType): boolean {
  if (type === 'SECTION') return target.type === 'SECTION'
  return target.type !== 'COMPONENT_SET' && !WRAPPERS.has(target.type)
}

/** Picks the container for a layer about to be drawn, skipping those that cannot hold its type. */
export function findDrawParent(cx: number, cy: number, type: NodeType, editor: Editor): string {
  const { currentPageId } = editor.state
  let target =
    editor.graph.hitTestDropTarget({ x: cx, y: cy }, { scopeId: currentPageId }) ?? undefined
  while (target && target.type !== 'CANVAS' && !takesDrawnLayer(target, type))
    target = parentOf(target, editor)
  return acceptingTarget(target, editor)?.id ?? currentPageId
}

/** Groups and booleans only wrap their children, so the search goes on above them. */
function holderOf(id: string, editor: Editor): string {
  let holder = parentOf(editor.graph.getNode(id), editor)
  while (holder?.parentId && WRAPPERS.has(holder.type)) holder = parentOf(holder, editor)
  return holder?.id ?? editor.state.currentPageId
}

/**
 * Gives the dropped layers their new parent. Layers whose container does not change are skipped,
 * which leaves their group intact.
 */
export function reparentDroppedNodes(editor: Editor, ids: string[], targetId: string | null) {
  const target = targetId ?? editor.state.currentPageId
  const arriving = ids.filter((id) => holderOf(id, editor) !== target)
  if (arriving.length > 0) editor.reparentNodes(arriving, target)
}
