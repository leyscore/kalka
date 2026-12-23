import type { CarriedLayers, EditorState } from '@kalka/core/editor'
import type { ViewportTransform } from '@kalka/core/geometry'
import { computeLayout } from '@kalka/core/layout'
import type { SceneGraph } from '@kalka/scene-graph'

import { CarriedBox } from './carried-box'
import type { DomSceneProjector } from './projector'

/** How long the view must stay still before artboards wake and sleep, and snapshots are taken. */
export const REST_MS = 150
/** What the tier work reads and drives of the projector. */
export type TierProjector = Pick<
  DomSceneProjector,
  | 'world'
  | 'setView'
  | 'applyTiers'
  | 'nextUnmeasured'
  | 'markMeasured'
  | 'needsCapture'
  | 'captureNext'
>

/**
 * How far the zoom may move from the one the moving world was last drawn at before the browser
 * draws it again. Chromium keeps a `will-change: transform` layer at the scale it was first
 * drawn at, so a zoom from the whole page to 100 % blew a small bitmap up until the view rested.
 */
export const RERASTER_ZOOM = 1.5

/** Whether the world drawn at `drawnZoom` must be drawn again to look sharp at `zoom`. */
export function needsReraster(zoom: number, drawnZoom: number): boolean {
  if (!(zoom > 0) || !(drawnZoom > 0)) return false
  return Math.max(zoom / drawnZoom, drawnZoom / zoom) > RERASTER_ZOOM
}

/** How often pictures held for an edit look again whether it ended, when nothing else asks. */
export const HOLD_RETRY_MS = 500

/** How long idle work waits for an idle moment at most. */
const IDLE_TIMEOUT_MS = 1000
/**
 * How long one slice of idle work runs before it yields, so input and frames come between
 * slices. Slices follow each other while work is left and the view rests; waiting for an idle
 * period before each piece left the page idle most of the time it took to load.
 */
export const SLICE_MS = 8

/**
 * Drives the projector's artboard tiers from the canvas: the view each frame, whether it rests,
 * and the work that waits for the view to rest, in short slices: laying out artboards that
 * sleep and were never laid out, indexing where the page's layers are, and taking the artboards'
 * snapshots and thumbnails, those on screen first.
 */
export class ArtboardTierWork {
  private movedAt = Number.NEGATIVE_INFINITY
  private width = 0
  private height = 0
  private restTimer: ReturnType<typeof setTimeout> | null = null
  private cancelIdle: (() => void) | null = null
  private destroyed = false
  private observer: ResizeObserver | null = null
  private transform = ''
  /** The zoom the world's compositor layer was drawn at, while it is one. */
  private layerZoom = 0
  /** The zoom of the view last followed. */
  private lastZoom = 0
  private readonly carriedBox = new CarriedBox()

  constructor(
    private readonly projector: TierProjector,
    private readonly getGraph: () => SceneGraph,
    private readonly redraw: () => void,
    /**
     * What the user is doing. Idle work waits while a gesture edits layers, such as a move or
     * resize. Pictures also wait while text is typed into a layer: they, a display list the
     * desktop captures in another window among them, would be taken again for each character
     * and thrown away at the next.
     */
    private readonly editing: Pick<
      EditorState,
      'transforming' | 'editingTextId' | 'currentPageId'
    > = {
      transforming: false,
      editingTextId: null,
      currentPageId: ''
    }
  ) {}

  /** Follows the size of the canvas's element. */
  observe(element: HTMLElement): void {
    this.resize(element.clientWidth, element.clientHeight)
    this.observer = new ResizeObserver(() => this.resize(element.clientWidth, element.clientHeight))
    this.observer.observe(element)
  }

  /** The canvas's size in CSS pixels. */
  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) return
    this.width = width
    this.height = height
    this.redraw()
  }

  /** The view moved: a gesture holds wakes and sleeps until it rests. */
  moved(now = performance.now()): void {
    this.movedAt = now
  }

  get resting(): boolean {
    return performance.now() - this.movedAt >= REST_MS
  }

  /**
   * Moves the projector's world to the view and gives it the view, before it flushes, so new
   * artboards start at their tier.
   */
  follow(view: ViewportTransform, carried: CarriedLayers | null = null): void {
    this.carriedBox.sync(this.projector.world, carried, this.getGraph(), view.zoom)
    const transform = `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`
    const world = this.projector.world.style
    if (transform !== this.transform) {
      // While the view moves, the world is one compositor layer, so a pan or zoom only moves
      // that layer. At rest it goes back to normal layers: one huge layer kept at every zoom
      // costs GPU tiles that weaker GPUs drop, leaving parts of the page undrawn.
      if (!world.willChange) {
        world.willChange = 'transform'
        this.layerZoom = view.zoom
      } else if (
        needsReraster(view.zoom, this.layerZoom) ||
        // The zoom stopped, as when a scroll follows it, at a scale the layer was not drawn at:
        // drawn again now, so the scroll does not move a blown-up bitmap until the view rests.
        (view.zoom === this.lastZoom && view.zoom !== this.layerZoom)
      ) {
        // The layer kept the scale it was drawn at: let it go for this frame, so the browser
        // draws the world at this zoom, and take it again on the next.
        world.willChange = ''
      }
      world.transform = transform
      this.transform = transform
      this.lastZoom = view.zoom
      this.moved()
      this.redrawAtRest()
    } else if (world.willChange) {
      if (this.resting) world.willChange = ''
      else this.redrawAtRest()
    }
    const window = this.projector.world.ownerDocument.defaultView
    this.projector.setView({
      panX: view.panX,
      panY: view.panY,
      zoom: view.zoom,
      width: this.width,
      height: this.height,
      pixelRatio: window?.devicePixelRatio ?? 1,
      resting: this.resting
    })
  }

  /** Moves artboards between tiers after a flush; true while work is left for the next frame. */
  apply(): boolean {
    const left = this.projector.applyTiers()
    const resting = this.resting
    // Idle work starts at rest only: looking for some reads every artboard, on each frame.
    if (resting) this.scheduleIdle()
    else this.redrawAtRest()
    return left && resting
  }

  destroy(): void {
    this.destroyed = true
    this.observer?.disconnect()
    this.observer = null
    if (this.restTimer !== null) clearTimeout(this.restTimer)
    this.restTimer = null
    this.cancelIdle?.()
    this.cancelIdle = null
  }

  private redrawAtRest(): void {
    if (this.restTimer !== null) return
    const wait = Math.max(0, this.movedAt + REST_MS - performance.now())
    this.restTimer = setTimeout(() => {
      this.restTimer = null
      if (!this.destroyed) this.redraw()
    }, wait + 1)
  }

  private get hasIdleWork(): boolean {
    return this.projector.nextUnmeasured() !== null || this.unindexed || this.projector.needsCapture
  }

  /** Whether the page on screen still has layers to index before the pointer looks them up. */
  private get unindexed(): boolean {
    const page = this.editing.currentPageId
    const graph = this.getGraph()
    return graph.hasNode(page) && !graph.layerIndex.isReady(page)
  }

  private scheduleIdle(): void {
    if (this.destroyed || this.cancelIdle || !this.hasIdleWork) return
    this.cancelIdle = whenIdle(() => {
      this.cancelIdle = null
      this.runSlice()
    }, IDLE_TIMEOUT_MS)
  }

  /**
   * A picture resolved: the next slice follows on the next task rather than when the page is
   * idle. Starting a picture costs the page little, and a page that draws a frame after each
   * picture is never idle, so waiting for idle started a few pictures a second at most.
   */
  private scheduleNext(): void {
    if (this.destroyed || this.cancelIdle || !this.hasIdleWork) return
    const handle = setTimeout(() => {
      this.cancelIdle = null
      this.runSlice()
    }, 0)
    this.cancelIdle = () => clearTimeout(handle)
  }

  /**
   * Runs idle work for one slice, then yields; the next slice follows at once while work is left.
   * Pictures resolve later and ask for the next slice themselves.
   */
  private runSlice(): void {
    if (this.destroyed) return
    if (this.editing.transforming) {
      // Laying out a sleeping artboard takes a long task; during a resize it dropped frames
      // on large documents. Counted as a move, so the retry comes once the gesture rests.
      this.moved()
      this.redrawAtRest()
      return
    }
    if (!this.resting) {
      // A gesture is on: try again once it rests.
      this.redrawAtRest()
      return
    }
    const start = performance.now()
    let held = false
    while (performance.now() - start < SLICE_MS) {
      const unmeasured = this.projector.nextUnmeasured()
      if (unmeasured) {
        // Laid out offscreen, as the canvas would lay it out had it shown it: derived, not an edit.
        const graph = this.getGraph()
        graph.applyDerivedLayoutDuring(() => computeLayout(graph, unmeasured))
        this.projector.markMeasured(unmeasured)
        continue
      }
      if (this.unindexed) {
        this.getGraph().layerIndex.prepare(this.editing.currentPageId)
        continue
      }
      if (!this.projector.needsCapture) break
      if (this.editing.editingTextId !== null) {
        held = true
        break
      }
      // Built now; drawn and encoded off the main thread, then the next slice is asked for.
      void this.projector.captureNext().then(
        () => this.scheduleNext(),
        () => this.scheduleNext()
      )
    }
    if (this.cancelIdle || !this.hasIdleWork) return
    const handle = setTimeout(
      () => {
        this.cancelIdle = null
        this.runSlice()
      },
      held && this.projector.nextUnmeasured() === null ? HOLD_RETRY_MS : 0
    )
    this.cancelIdle = () => clearTimeout(handle)
  }
}

/** The layers the user works on in a view: its selection and what a gesture edits. */
export function* activeLayers(state: EditorState): Generator<string> {
  // A marquee selects and lets go of artboards as it passes: each would wake a document the
  // drag never uses, and a frame of the drag took ten times its budget. They wake at its end.
  if (!state.marquee) yield* state.selectedIds
  if (state.editingTextId) yield state.editingTextId
  if (state.nodeEditState) yield state.nodeEditState.nodeId
  if (state.rotationPreview) yield state.rotationPreview.nodeId
}

/** Runs `task` once the page is idle, or after `timeoutMs` at the latest; returns its cancel. */
function whenIdle(task: () => void, timeoutMs: number): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(task, { timeout: timeoutMs })
    return () => window.cancelIdleCallback(handle)
  }
  // Safari before 18 has no idle callbacks.
  const handle = window.setTimeout(task, Math.min(timeoutMs, 250))
  return () => window.clearTimeout(handle)
}
