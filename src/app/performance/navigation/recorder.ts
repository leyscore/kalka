import type { ViewportTransform } from '@kalka/core/geometry'
import { subscribeNavigationTrace, type NavigationTraceEvent } from '@kalka/core/profiler'

/** What the browser itself tells a recording, beside the canvas's own steps. */
interface BrowserTraceEvent {
  name: 'animation:frame' | 'main:long-task'
  timestamp: number
  detail: { durationMs?: number }
}

/** A gesture and what the canvas did with it, as `bun run benchmark:navigation` reads it. */
export type NavigationRecording = ReturnType<ReturnType<typeof startNavigationRecorder>>

/** What it takes to send a wheel event again, and when it came. */
function wheelSample(event: WheelEvent, timeMs: number) {
  const { deltaX, deltaY, deltaMode, clientX, clientY, ctrlKey, metaKey, shiftKey } = event
  // Safari's own field: whether the content follows the fingers.
  const inverted: unknown = Reflect.get(event, 'webkitDirectionInvertedFromDevice')
  return {
    timeMs,
    deltaX,
    deltaY,
    deltaMode,
    clientX,
    clientY,
    ctrlKey,
    metaKey,
    shiftKey,
    cancelable: event.cancelable,
    directionInvertedFromDevice: typeof inverted === 'boolean' ? inverted : undefined
  }
}

/** Sizes and density, which decide how much there is to draw. */
function environmentOf(canvas: HTMLCanvasElement) {
  const { width: canvasWidth, height: canvasHeight } = canvas.getBoundingClientRect()
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    devicePixelRatio,
    viewportWidth: innerWidth,
    viewportHeight: innerHeight,
    canvasWidth,
    canvasHeight
  }
}

/** Calls `onFrame` before each picture the browser shows, until stopped. */
function watchFrames(onFrame: (time: number) => void): () => void {
  let next = 0
  const tick = (time: number) => {
    onFrame(time)
    next = requestAnimationFrame(tick)
  }
  next = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(next)
}

/** Calls `onTask` for work that held the main thread, in browsers that tell of it. */
function watchLongTasks(onTask: (task: PerformanceEntry) => void): () => void {
  if (!PerformanceObserver.supportedEntryTypes.includes('longtask')) return () => undefined
  const observer = new PerformanceObserver((list) => list.getEntries().forEach(onTask))
  observer.observe({ type: 'longtask' })
  return () => observer.disconnect()
}

function watchWheel(canvas: HTMLCanvasElement, onWheel: (event: WheelEvent) => void): () => void {
  // Captured, so that it is timed before the canvas acts on it.
  const options = { capture: true, passive: true }
  canvas.addEventListener('wheel', onWheel, options)
  return () => canvas.removeEventListener('wheel', onWheel, options)
}

/** Records wheel events and what follows from them until the returned function ends it. */
export function startNavigationRecorder(
  canvas: HTMLCanvasElement,
  name: string,
  initialViewport: ViewportTransform
) {
  const start = performance.now()
  const wheel: Array<ReturnType<typeof wheelSample>> = []
  const trace: Array<NavigationTraceEvent | BrowserTraceEvent> = []
  const watches = [
    watchFrames((time) => {
      trace.push({ name: 'animation:frame', timestamp: time - start, detail: {} })
    }),
    watchLongTasks(({ startTime, duration: durationMs }) => {
      trace.push({ name: 'main:long-task', timestamp: startTime - start, detail: { durationMs } })
    }),
    watchWheel(canvas, (event) => wheel.push(wheelSample(event, performance.now() - start))),
    subscribeNavigationTrace((event) => {
      trace.push({ ...event, timestamp: event.timestamp - start })
    })
  ]

  return () => {
    for (const end of watches) end()
    return {
      schemaVersion: 1 as const,
      name,
      source: 'macos-trackpad' as const,
      recordedAt: new Date().toISOString(),
      environment: environmentOf(canvas),
      initialViewport,
      wheel,
      trace
    }
  }
}
