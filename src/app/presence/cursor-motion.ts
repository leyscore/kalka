import type { PresenceCursor } from '@kalka/core/canvas'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'
import { animationsEnabled } from '@/app/shell/motion'

import {
  CURSOR_GLIDE_MS,
  FOLLOW_GLIDE_MS,
  glideAt,
  glideProgress,
  retarget,
  type Glide
} from './motion'

/** `id` ties a cursor to its previous position, which it glides from. */
export type TrackedCursor = PresenceCursor & { id: string }

type MoveView = (x: number, y: number, zoom: number) => void

interface ViewMotion {
  path: Glide
  zoom: { from: number; to: number }
  move: MoveView
}

/** Everything that moves on one document's canvas, drawn by a single animation frame loop. */
interface Stage {
  cursors: readonly TrackedCursor[]
  paths: Map<string, Glide>
  view: ViewMotion | null
  frameRequested: boolean
}

const stages = new WeakMap<EditorStore, Stage>()

function stageOf(store: EditorStore): Stage {
  const known = stages.get(store)
  if (known) return known
  const stage: Stage = { cursors: [], paths: new Map(), view: null, frameRequested: false }
  stages.set(store, stage)
  return stage
}

/** False with animations off, and where nothing draws frames, as in a unit test. */
export function canAnimate(): boolean {
  return animationsEnabled.value && typeof requestAnimationFrame === 'function'
}

function requestStep(store: EditorStore, stage: Stage): void {
  if (stage.frameRequested) return
  stage.frameRequested = true
  requestAnimationFrame(() => {
    stage.frameRequested = false
    step(store, stage, performance.now())
  })
}

/** Places the cursors for `now`, and says whether any is still on its way. */
function stepCursors(store: EditorStore, { cursors, paths }: Stage, now: number): boolean {
  let moving = false
  store.state.presenceCursors = cursors.map((cursor) => {
    const path = paths.get(cursor.id)
    if (!path) return cursor
    const { point, done } = glideAt(path, now)
    moving ||= !done
    return { ...cursor, ...point }
  })
  store.requestRepaint()
  return moving
}

/** Moves the view for `now`, and says whether it is still on its way. */
function stepView(stage: Stage, now: number): boolean {
  if (!stage.view) return false
  const { path, zoom, move } = stage.view
  const { point, done } = glideAt(path, now)
  // A constant ratio per frame, so zooming in looks as steady as zooming out.
  move(point.x, point.y, zoom.from * (zoom.to / zoom.from) ** glideProgress(path, now))
  if (done) stage.view = null
  return !done
}

function step(store: EditorStore, stage: Stage, now: number): void {
  const cursorsMoving = stepCursors(store, stage, now)
  const viewMoving = stepView(stage, now)
  if (cursorsMoving || viewMoving) requestStep(store, stage)
}

/**
 * Makes `cursors` the ones on the canvas. One already there glides on from where it is drawn, a
 * new one appears in place, and without animations all of them jump.
 */
export function showCursors(store: EditorStore, cursors: readonly TrackedCursor[]): void {
  const stage = stageOf(store)
  const now = performance.now()
  const previous = canAnimate() ? stage.paths : null
  stage.cursors = cursors
  stage.paths = new Map(
    cursors.map((cursor) => [
      cursor.id,
      retarget(previous?.get(cursor.id), { x: cursor.x, y: cursor.y }, now, CURSOR_GLIDE_MS)
    ])
  )
  step(store, stage, now)
}

function viewCenter(store: EditorStore): Vector {
  const { panX, panY, zoom } = store.state
  const middle = store.viewportCanvasCenter()
  return { x: (middle.x - panX) / zoom, y: (middle.y - panY) / zoom }
}

/**
 * Brings `target` to the center of the view at `zoom`, calling `move` for every step on the way,
 * or once when nothing animates. A glide under way bends toward the new target.
 */
export function glideViewTo(
  store: EditorStore,
  target: Vector,
  zoom: number,
  move: MoveView
): void {
  const stage = stageOf(store)
  if (!canAnimate()) {
    stage.view = null
    move(target.x, target.y, zoom)
    return
  }
  const now = performance.now()
  const from = stage.view ? glideAt(stage.view.path, now).point : viewCenter(store)
  const zoomNow = store.state.zoom
  if (from.x === target.x && from.y === target.y && zoomNow === zoom) return
  stage.view = {
    path: { from, to: target, start: now, duration: FOLLOW_GLIDE_MS },
    zoom: { from: zoomNow, to: zoom },
    move
  }
  requestStep(store, stage)
}

/** Leaves the view where its glide has brought it. */
export function stopViewGlide(store: EditorStore): void {
  stageOf(store).view = null
}
