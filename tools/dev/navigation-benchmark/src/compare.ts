import { mapValues } from 'es-toolkit/object'

import type { NavigationMetrics } from './metrics.ts'

/** What tells whether navigation got better or worse. */
const COMPARED = {
  displayFrameP95Ms: (run) => run.displayFrameIntervalsMs.p95,
  displayFrameP99Ms: (run) => run.displayFrameIntervalsMs.p99,
  renderP95Ms: (run) => run.renderDurationsMs.p95,
  inputToRenderP95Ms: (run) => run.eventToRenderEndMs.p95,
  zoomAnchorDriftMaxPx: (run) => run.zoomAnchorDriftPx.max,
  maximumJumpPx: (run) => run.maximumJumpPx,
  finalInputToCrispMs: (run) => run.finalInputToCrispMs,
  longTaskTotalMs: (run) => run.longTasks.totalMs
} satisfies Record<string, (run: NavigationMetrics) => number | null>

/** Both values of each measure, with their difference and ratio when they have one. */
export function compareRuns(baseline: NavigationMetrics, candidate: NavigationMetrics) {
  return mapValues(COMPARED, (measure: (run: NavigationMetrics) => number | null) => {
    const [before, after] = [measure(baseline), measure(candidate)]
    const isMeasured = before !== null && after !== null
    return {
      baseline: before,
      candidate: after,
      delta: isMeasured ? after - before : null,
      ratio: isMeasured && before !== 0 ? after / before : null
    }
  })
}
