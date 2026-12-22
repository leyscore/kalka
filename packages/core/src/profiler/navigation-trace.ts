/** What each step between the wheel and the canvas tells a recording. */
interface NavigationTraceDetails {
  'wheel:received': Pick<
    WheelEvent,
    'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'clientX' | 'clientY'
  > & { trusted: boolean }
  /** The wheel events of a frame, applied together. */
  'wheel:flush': { deltaX: number; deltaY: number; zoom: boolean; zoomScale: number }
  'viewport:changed': {
    panX: number
    panY: number
    zoom: number
    previousPanX: number
    previousPanY: number
    previousZoom: number
  }
  'navigation:phase': {
    phase: string
    previousPhase: string
    generation: number
    lastInputAt: number
  }
  'render:requested': { kind: 'render' | 'repaint'; renderVersion: number; sceneVersion: number }
}

type NavigationStep = keyof NavigationTraceDetails

/** A step, when it happened on the `performance.now()` clock, and what it did. */
export interface NavigationTraceEvent<Step extends NavigationStep = NavigationStep> {
  name: Step
  timestamp: number
  detail: NavigationTraceDetails[Step]
}

type NavigationTraceListener = (event: NavigationTraceEvent) => void

const listeners = new Set<NavigationTraceListener>()

/** Tells the recordings under way of a step, and marks it on the browser's own timeline. */
export function emitNavigationTrace<Step extends NavigationStep>(
  name: Step,
  detail: NavigationTraceDetails[Step]
): void {
  if (listeners.size === 0) return
  const { startTime: timestamp } = performance.mark(`kalka:${name}`, { detail })
  for (const listener of listeners) listener({ name, timestamp, detail })
}

/** Hears of every step until the returned function is called. */
export function subscribeNavigationTrace(listener: NavigationTraceListener): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
