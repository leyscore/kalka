import { DEFAULT_FRAME_FILL } from '@kalka/core/constants'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

import type { VersionFrame } from './set'
import type { VersionTheme } from './themes'

/** Space between the versions of a set, and between the set and what the page had. */
export const VERSION_GAP = 120
const SET_MARGIN = 200
/** A new screen's width when nothing on the page suggests one. */
const DEFAULT_WIDTH = 1440
/** How tall an empty version starts; it grows with what is written in it. */
const EMPTY_HEIGHT = 1024

export interface VersionPlan {
  theme: VersionTheme
  letter: string
  /** The artboard's name. */
  label: string
}

/** A screen to make versions or states of, and the layer in it they change. */
export interface VersionSource {
  screenId: string
  targetId: string
}

/** The artboard a layer belongs to: its top-level frame on the page. */
export function screenOf(graph: SceneGraph, nodeId: string): SceneNode | undefined {
  let node = graph.getNode(nodeId)
  while (node?.parentId) {
    const parent = graph.getNode(node.parentId)
    if (!parent || parent.type === 'CANVAS') break
    node = parent
  }
  return node && node.type !== 'CANVAS' ? node : undefined
}

/** Where a layer sits under its artboard, as child indices, to find its copy in a copy. */
function pathFrom(graph: SceneGraph, ancestorId: string, nodeId: string): number[] | null {
  const path: number[] = []
  let id = nodeId
  while (id !== ancestorId) {
    const node = graph.getNode(id)
    const parent = node?.parentId ? graph.getNode(node.parentId) : undefined
    if (!node || !parent) return null
    path.unshift(parent.childIds.indexOf(id))
    id = parent.id
  }
  return path
}

function follow(graph: SceneGraph, rootId: string, path: readonly number[]): string | undefined {
  let id: string | undefined = rootId
  for (const index of path) id = id ? graph.getNode(id)?.childIds[index] : undefined
  return id
}

/** The right edge of what the page holds, and the top of its first row, to place a set beside. */
function pageExtent(graph: SceneGraph, pageId: string): { right: number; top: number } | null {
  const children = graph.getChildren(pageId)
  if (children.length === 0) return null
  return {
    right: Math.max(...children.map((node) => node.x + node.width)),
    top: Math.min(...children.map((node) => node.y))
  }
}

/** The width new screens take: the selected screen's, else the widest frame on the page. */
function referenceWidth(store: EditorStore, pageId: string): number {
  const graph = store.graph
  for (const id of store.state.selectedIds) {
    const screen = screenOf(graph, id)
    if (screen?.type === 'FRAME') return screen.width
  }
  const frames = graph.getChildren(pageId).filter((node) => node.type === 'FRAME')
  return frames.length > 0 ? Math.max(...frames.map((node) => node.width)) : DEFAULT_WIDTH
}

/**
 * Puts the artboards of a set side by side to the right of the page's content, as one undo
 * step: empty ones that grow with what is written in them, or copies of a screen. Returns them
 * in plan order.
 */
export function createVersionFrames(
  store: EditorStore,
  pageId: string,
  plans: readonly VersionPlan[],
  source?: VersionSource
): VersionFrame[] {
  const graph = store.graph
  const screen = source ? graph.getNode(source.screenId) : undefined
  const path = source && screen ? pathFrom(graph, screen.id, source.targetId) : null
  const extent = pageExtent(graph, pageId)
  const width = screen?.width ?? referenceWidth(store, pageId)
  let x = extent ? extent.right + SET_MARGIN : 0
  const y = screen?.y ?? extent?.top ?? 0

  const finish = store.captureDocumentChange(pageId)
  const frames: VersionFrame[] = []
  for (const plan of plans) {
    const copy = screen ? graph.cloneTree(screen.id, pageId, { name: plan.label, x, y }) : null
    const frame =
      copy ??
      graph.createNode('FRAME', pageId, {
        name: plan.label,
        x,
        y,
        width,
        height: EMPTY_HEIGHT,
        minHeight: EMPTY_HEIGHT,
        layoutMode: 'VERTICAL',
        primaryAxisSizing: 'HUG',
        counterAxisSizing: 'FIXED',
        clipsContent: true,
        fills: [structuredClone(DEFAULT_FRAME_FILL)]
      })
    const targetId = copy && path ? follow(graph, copy.id, path) : undefined
    frames.push({ ...plan, id: frame.id, targetId: targetId ?? frame.id })
    x += frame.width + VERSION_GAP
  }
  store.runLayoutForNode(pageId)
  const change = finish()
  store.pushUndoStep({
    label: 'Make versions',
    forward: () => store.restoreDocumentChange(change, 'after'),
    inverse: () => store.restoreDocumentChange(change, 'before')
  })
  store.requestRender()
  return frames
}

/** The box around the artboards of a set, in canvas coordinates. */
export function framesBounds(
  graph: SceneGraph,
  ids: readonly string[]
): { x: number; y: number; right: number; bottom: number } | null {
  const nodes = ids.flatMap((id) => graph.getNode(id) ?? [])
  if (nodes.length === 0) return null
  const boxes = nodes.map((node) => ({ ...graph.getAbsolutePosition(node.id), node }))
  return {
    x: Math.min(...boxes.map((box) => box.x)),
    y: Math.min(...boxes.map((box) => box.y)),
    right: Math.max(...boxes.map((box) => box.x + box.node.width)),
    bottom: Math.max(...boxes.map((box) => box.y + box.node.height))
  }
}

/** Brings the artboards of a set into view. */
export function showFrames(store: EditorStore, ids: readonly string[]): void {
  const box = framesBounds(store.graph, ids)
  if (!box) return
  const { x, y, right, bottom } = box
  store.zoomToBounds({ x, y, width: right - x, height: bottom - y }, 1, { animate: true })
}
