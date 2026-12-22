import { partition } from 'es-toolkit/array'
import * as v from 'valibot'

import type { Recording, TraceEvent } from './recording.ts'

const DistributionSchema = v.object({
  count: v.number(),
  min: v.number(),
  median: v.number(),
  p95: v.number(),
  p99: v.number(),
  max: v.number(),
  mean: v.number()
})
/** How many waits lasted longer than a frame at 120, 60 and 30 Hz, and than 50 ms. */
const LateFramesSchema = v.object({
  over8Ms: v.number(),
  over16Ms: v.number(),
  over33Ms: v.number(),
  over50Ms: v.number()
})

/** What a run writes in `metrics.json`. */
export const MetricsSchema = v.object({
  durationMs: v.number(),
  eventCount: v.number(),
  viewportUpdateCount: v.number(),
  renderCount: v.number(),
  displayFrameIntervalsMs: DistributionSchema,
  renderFrameIntervalsMs: DistributionSchema,
  renderDurationsMs: DistributionSchema,
  eventToViewportMs: DistributionSchema,
  eventToRenderEndMs: DistributionSchema,
  zoomAnchorDriftPx: DistributionSchema,
  maximumJumpPx: v.number(),
  finalInputToCrispMs: v.nullable(v.number()),
  scheduler: v.object({
    frameCount: v.number(),
    maximumJobsPerFrame: v.number(),
    maximumJobRenderMs: v.number(),
    overBudgetJobs: v.number(),
    maximumDeadlineOverrunMs: v.number(),
    cancelledJobs: v.number()
  }),
  longTasks: v.object({ count: v.number(), totalMs: v.number(), maximumMs: v.number() }),
  missedDisplayFrames: LateFramesSchema,
  renderGaps: LateFramesSchema
})

export type Distribution = v.InferOutput<typeof DistributionSchema>
export type NavigationMetrics = v.InferOutput<typeof MetricsSchema>

const thousandths = (value: number) => Math.round(value * 1000) / 1000
const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0)
const largest = (values: readonly number[]) => values.reduce((a, b) => Math.max(a, b), 0)

/** Sums up values with nearest-rank percentiles, so that each is a value that was measured. */
export function distribution(values: readonly number[]): Distribution {
  const count = values.length
  const sorted = values.toSorted((a, b) => a - b)
  const rank = (part: number) => thousandths(sorted[Math.max(0, Math.ceil(count * part) - 1)] ?? 0)
  return {
    count,
    min: rank(0),
    median: rank(0.5),
    p95: rank(0.95),
    p99: rank(0.99),
    max: rank(1),
    mean: count === 0 ? 0 : thousandths(total(sorted) / count)
  }
}

/** A number of an event, or what stands for it when the event has none. */
function field(event: TraceEvent, key: string, missing = 0): number {
  const value = event.detail[key]
  return typeof value === 'number' ? value : missing
}

const fields = (events: readonly TraceEvent[], key: string) =>
  events.filter((event) => typeof event.detail[key] === 'number').map((event) => field(event, key))

const waits = (events: readonly TraceEvent[]) =>
  events.slice(1).map((event, index) => event.timestamp - events[index].timestamp)

/** The time from each event to the first answer that is not older; both lists are in order. */
function delays(events: readonly TraceEvent[], answers: readonly TraceEvent[]): number[] {
  const found: number[] = []
  let next = 0
  for (const { timestamp } of events) {
    while (next < answers.length && answers[next].timestamp < timestamp) next++
    if (next === answers.length) break
    found.push(answers[next].timestamp - timestamp)
  }
  return found
}

/** How long each render took: renders end in the order in which they started. */
function renderTimes(trace: readonly TraceEvent[], ends: ReadonlySet<TraceEvent>): number[] {
  const started: number[] = []
  const times: number[] = []
  for (const event of trace) {
    if (event.name === 'render:start') started.push(event.timestamp)
    if (!ends.has(event)) continue
    const start = started.shift()
    if (start !== undefined) times.push(event.timestamp - start)
  }
  return times
}

/** How far the point under the pointer moved on screen at each step of a zoom around it. */
function anchorDrifts({ wheel }: Recording, viewports: readonly TraceEvent[]): number[] {
  const pointer = wheel.findLast((sample) => sample.ctrlKey || sample.metaKey)
  if (!pointer) return []
  return viewports.flatMap((event) => {
    const zoom = field(event, 'zoom', Number.NaN)
    const before = field(event, 'previousZoom', Number.NaN)
    if (Number.isNaN(zoom) || Number.isNaN(before) || zoom === before) return []
    const drift = (at: number, pan: string, previousPan: string) =>
      ((at - field(event, previousPan)) / before) * zoom + field(event, pan) - at
    return Math.hypot(
      drift(pointer.clientX, 'panX', 'previousPanX'),
      drift(pointer.clientY, 'panY', 'previousPanY')
    )
  })
}

/** How far the view moved between each frame and the one before. */
const jumps = (frames: readonly TraceEvent[]) =>
  frames.slice(1).map((frame, index) => {
    const moved = (pan: string) => field(frame, pan) - field(frames[index], pan)
    return Math.hypot(moved('panX'), moved('panY'))
  })

function lateFrames(intervals: readonly number[]): NavigationMetrics['renderGaps'] {
  const longerThan = (limit: number) => intervals.filter((interval) => interval > limit).length
  return {
    over8Ms: longerThan(1000 / 120),
    over16Ms: longerThan(1000 / 60),
    over33Ms: longerThan(1000 / 30),
    over50Ms: longerThan(50)
  }
}

function isCrisp({ name, detail }: TraceEvent): boolean {
  if (name === 'render:end')
    return detail.layer !== 'tiled-scheduler' && detail.backingCrisp === true
  return name === 'backing:crisp' || name === 'tiles:coverage-complete'
}

export function navigationMetrics(recording: Recording): NavigationMetrics {
  const trace = recording.trace.toSorted((a, b) => a.timestamp - b.timestamp)
  const named = (name: string) => trace.filter((event) => event.name === name)

  // The scheduler of tiles reports its frames as renders; they are counted apart.
  const [scheduled, renders] = partition(
    named('render:end'),
    (event) => event.detail.layer === 'tiled-scheduler'
  )
  const inputs = named('wheel:received')
  const viewports = named('viewport:changed')
  const longTasks = fields(named('main:long-task'), 'durationMs')

  // Frames count while the gesture lasts, and until the last input had the time to show.
  const lastInput = inputs.at(-1)?.timestamp ?? recording.wheel.at(-1)?.timeMs ?? 0
  const duringGesture = (event: TraceEvent) => event.timestamp <= lastInput + 50
  const displayWaits = waits(named('animation:frame').filter(duringGesture))
  const renderWaits = waits(renders.filter(duringGesture))
  const crisp = trace.find((event) => event.timestamp >= lastInput && isCrisp(event))

  return {
    durationMs: thousandths((trace.at(-1)?.timestamp ?? 0) - (trace.at(0)?.timestamp ?? 0)),
    eventCount: inputs.length || recording.wheel.length,
    viewportUpdateCount: viewports.length,
    renderCount: renders.length,
    displayFrameIntervalsMs: distribution(displayWaits),
    renderFrameIntervalsMs: distribution(renderWaits),
    renderDurationsMs: distribution(renderTimes(trace, new Set(renders))),
    eventToViewportMs: distribution(delays(inputs, viewports)),
    eventToRenderEndMs: distribution(delays(inputs, renders)),
    zoomAnchorDriftPx: distribution(anchorDrifts(recording, viewports)),
    maximumJumpPx: thousandths(largest(jumps(renders))),
    finalInputToCrispMs: crisp ? thousandths(crisp.timestamp - lastInput) : null,
    scheduler: {
      frameCount: scheduled.length,
      maximumJobsPerFrame: largest(
        scheduled.map(
          (event) => field(event, 'mandatoryCompleted') + field(event, 'interruptibleCompleted')
        )
      ),
      maximumJobRenderMs: thousandths(largest(fields(scheduled, 'maximumJobRenderMs'))),
      overBudgetJobs: total(fields(scheduled, 'overBudgetJobs')),
      maximumDeadlineOverrunMs: thousandths(largest(fields(scheduled, 'deadlineOverrunMs'))),
      cancelledJobs: total(fields(scheduled, 'cancelledJobs'))
    },
    longTasks: {
      count: longTasks.length,
      totalMs: thousandths(total(longTasks)),
      maximumMs: thousandths(largest(longTasks))
    },
    missedDisplayFrames: lateFrames(displayWaits),
    renderGaps: lateFrames(renderWaits)
  }
}
