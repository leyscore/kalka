import { shallowRef, toRaw, type ShallowRef } from 'vue'

import { projectMemoryOf, reviewedFrameOf, type SceneGraph } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

import { differingAreas, type Pixels } from './diff'

/**
 * Compare: two frames shown at the same width, side by side, one over the other, or with the
 * areas that differ outlined, to see where a render strays from the mockup or the site it came
 * from. It only looks: nothing in the document changes.
 */

export const COMPARE_MODES = ['side', 'overlay', 'diff'] as const
export type CompareMode = (typeof COMPARE_MODES)[number]

export interface CompareState {
  /** The frame being checked. */
  left: string
  /** What it is checked against: the reference when the project has one. */
  right: string
  mode: CompareMode
  /** How much of the left frame shows over the right one in Overlay, from 0 to 1. */
  opacity: number
}

/** The widest both renders are made, in pixels: enough to read a page, light enough to diff. */
export const MAX_COMPARE_WIDTH = 1440

const FRAME_TYPES = new Set(['FRAME', 'COMPONENT', 'COMPONENT_SET', 'SECTION', 'INSTANCE'])

const states = new WeakMap<EditorStore, ShallowRef<CompareState | null>>()

/**
 * The comparison open in an editor, or null. It is kept per editor, not per document graph: a
 * file opened in the tab replaces the graph, which is not reactive, so a view that read the old
 * graph's comparison never saw the one the toolbar opened. A replaced document closes it.
 */
export function compareStateOf(store: EditorStore): ShallowRef<CompareState | null> {
  const editor = toRaw(store)
  let state = states.get(editor)
  if (!state) {
    const created = shallowRef<CompareState | null>(null)
    store.onEditorEvent('graph:replaced', () => (created.value = null))
    states.set(editor, created)
    state = created
  }
  return state
}

/** Frames the project keeps as references, such as a site imported by its link. */
export function referenceFrames(graph: SceneGraph): string[] {
  return projectMemoryOf(graph)
    .references.map((reference) => reference.nodeId)
    .filter((id): id is string => id !== undefined && graph.getNode(id) !== undefined)
}

/** The frames of the current page that can be compared, in page order. */
export function comparableFrames(store: EditorStore): string[] {
  return store.graph
    .getChildren(store.state.currentPageId)
    .filter((node) => FRAME_TYPES.has(node.type) && node.visible)
    .map((node) => node.id)
}

/** The frame the selection is in, which Compare starts from. */
export function selectedFrame(store: EditorStore): string | null {
  for (const id of store.state.selectedIds) {
    const frame = reviewedFrameOf(store.graph, id)
    if (frame) return frame
  }
  return null
}

/**
 * What a frame is compared with first: a reference of the project when there is one, or else the
 * frame nearest to it on the page.
 */
export function counterpartOf(store: EditorStore, frameId: string): string | null {
  const graph = store.graph
  const reference = referenceFrames(graph).find((id) => id !== frameId)
  if (reference) return reference
  const origin = graph.getAbsolutePosition(frameId)
  let nearest: string | null = null
  let best = Number.POSITIVE_INFINITY
  for (const id of comparableFrames(store)) {
    if (id === frameId) continue
    const at = graph.getAbsolutePosition(id)
    const distance = Math.hypot(at.x - origin.x, at.y - origin.y)
    if (distance < best) {
      best = distance
      nearest = id
    }
  }
  return nearest
}

export type OpenCompareResult = 'opened' | 'select' | 'alone'

/** The page's first frame in reading order: top to bottom, then left to right. */
function firstFrame(store: EditorStore, frames: readonly string[]): string | null {
  const graph = store.graph
  const placed = frames.map((id) => ({ id, at: graph.getAbsolutePosition(id) }))
  placed.sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x)
  return placed[0]?.id ?? null
}

/**
 * Opens Compare on the selected frame and its counterpart. With nothing selected it starts from
 * the page's first frame, such as version A of a set, and the bar picks the other side: a page
 * of versions opens on the first two instead of asking for a selection first.
 */
export function openCompare(store: EditorStore, mode: CompareMode = 'side'): OpenCompareResult {
  const frames = comparableFrames(store)
  const left = selectedFrame(store) ?? (frames.length >= 2 ? firstFrame(store, frames) : null)
  if (!left) return 'select'
  const right = counterpartOf(store, left)
  if (!right) return 'alone'
  compareStateOf(store).value = { left, right, mode, opacity: 0.5 }
  return 'opened'
}

export function closeCompare(store: EditorStore): void {
  compareStateOf(store).value = null
}

export function updateCompare(store: EditorStore, change: Partial<CompareState>): void {
  const state = compareStateOf(store)
  if (state.value) state.value = { ...state.value, ...change }
}

export interface RenderedFrame {
  id: string
  url: string
  pixels: Pixels
}

export interface RenderedPair {
  left: RenderedFrame
  right: RenderedFrame
  /** The width both were drawn at, in the frames' own pixels. */
  width: number
  /** The areas that differ, in the renders' pixels. */
  areas: ReturnType<typeof differingAreas>
}

/**
 * Draws both frames at the same width and finds where they differ. Null when either cannot be
 * drawn. The caller revokes the returned URLs with {@link releasePair}.
 */
export async function renderPair(
  store: EditorStore,
  leftId: string,
  rightId: string
): Promise<RenderedPair | null> {
  const left = store.graph.getNode(leftId)
  const right = store.graph.getNode(rightId)
  if (!left || !right || left.width <= 0 || right.width <= 0) return null
  const width = Math.round(Math.min(MAX_COMPARE_WIDTH, Math.max(left.width, right.width)))
  const [a, b] = await Promise.all([
    renderAtWidth(store, leftId, left.width, width),
    renderAtWidth(store, rightId, right.width, width)
  ])
  if (!a || !b) {
    if (a) URL.revokeObjectURL(a.url)
    if (b) URL.revokeObjectURL(b.url)
    return null
  }
  return { left: a, right: b, width, areas: differingAreas(a.pixels, b.pixels) }
}

export function releasePair(pair: RenderedPair | null): void {
  if (!pair) return
  URL.revokeObjectURL(pair.left.url)
  URL.revokeObjectURL(pair.right.url)
}

async function renderAtWidth(
  store: EditorStore,
  id: string,
  frameWidth: number,
  width: number
): Promise<RenderedFrame | null> {
  const bytes = await store.renderExportImage([id], width / frameWidth, 'PNG')
  if (!bytes) return null
  const blob = new Blob([bytes.slice()], { type: 'image/png' })
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  const data = context.getImageData(0, 0, canvas.width, canvas.height)
  return {
    id,
    url: URL.createObjectURL(blob),
    pixels: { width: data.width, height: data.height, data: data.data }
  }
}
