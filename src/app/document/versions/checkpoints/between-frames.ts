import type { EditorStore } from '@/app/editor/active-store'
import { gestureRest } from '@/app/runtime/gesture-rest'

import { pagesInFile } from './unread-pages'

/** A version given up while it was written, because the document changed under it. */
export class CheckpointInterruptedError extends Error {
  constructor() {
    super('The document changed while its version was written')
    this.name = 'CheckpointInterruptedError'
  }
}

/** How long a hidden window, which draws no frame, holds the writing back. */
const HIDDEN_FRAME_MS = 100

/**
 * Resolves once the next frame is drawn. A timer alone does not let one through: timers run
 * ahead of frames, and slices that followed each other drew a frame every 65 ms.
 */
async function nextFrame(): Promise<void> {
  const frame = new Promise<void>((resolve) => {
    // Nothing draws frames outside a window: the timer below stands in.
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve())
  })
  const late = new Promise<void>((resolve) => {
    setTimeout(resolve, HIDDEN_FRAME_MS)
  })
  await Promise.race([frame, late])
  // After the frame's own work, so the slice does not hold its drawing back.
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })
}

/** How long a version is written at a stretch before a frame is let through. */
const CHECKPOINT_SLICE_MS = 8
/** How long a gesture may hold the writing back: its slices would cost it every other frame. */
const GESTURE_WAIT_MS = 30_000

/**
 * Lets a frame through once a slice of writing is spent, and gives the write up when the
 * document changed meanwhile: a version is written from layers that hold still. Nothing is
 * written during a gesture.
 */
function betweenFrames(store: EditorStore): () => Promise<void> {
  const scene = store.state.sceneVersion
  let since = performance.now()
  return async () => {
    if (performance.now() - since < CHECKPOINT_SLICE_MS) return
    await nextFrame()
    await gestureRest(GESTURE_WAIT_MS)
    if (store.state.sceneVersion !== scene) throw new CheckpointInterruptedError()
    since = performance.now()
  }
}

/**
 * The document as a version's bytes. One with pages nobody opened is a `.fig`, which takes them
 * from its file as they are; a `.kalka` needs every page loaded, more than the app can hold for a
 * large design system. A `.kalka` kept on its own, with nobody waiting for it, is written between
 * frames: a large document took seconds in one stretch, with the app frozen.
 */
export async function writeVersion(store: EditorStore, unattended: boolean): Promise<Uint8Array> {
  if (unattended) await gestureRest(GESTURE_WAIT_MS)
  if (pagesInFile(store.graph).size > 0) {
    const { exportFigFile } = await import('@kalka/core/io/formats/fig')
    return exportFigFile(store.graph, { documentName: store.state.documentName })
  }
  const { writeKalkaArchive } = await import('@kalka/core/io/formats/kalka')
  return writeKalkaArchive(store.graph, unattended ? { pause: betweenFrames(store) } : {})
}
