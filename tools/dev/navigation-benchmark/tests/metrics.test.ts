import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { distribution, navigationMetrics } from '../src/metrics.ts'
import { type Recording, RecordingSchema, type TraceEvent } from '../src/recording.ts'

const at = (timestamp: number, name: string, detail: TraceEvent['detail'] = {}): TraceEvent => ({
  timestamp,
  name,
  detail
})

function recording(trace: TraceEvent[], wheel: object[] = []): Recording {
  return v.parse(RecordingSchema, {
    schemaVersion: 1,
    name: 'pinch',
    source: 'synthetic',
    recordedAt: '',
    environment: {},
    initialViewport: { panX: 0, panY: 0, zoom: 1 },
    wheel: wheel.map((sample) => ({ timeMs: 0, deltaX: 0, deltaY: -1, deltaMode: 0, ...sample })),
    trace
  })
}

describe('a distribution', () => {
  test('gives values that were measured', () => {
    const summary = { count: 5, min: 1, median: 3, p95: 100, p99: 100, max: 100, mean: 22 }
    expect(distribution([100, 3, 1, 2, 4])).toEqual(summary)
  })

  test('is zero without values', () => {
    const summary = { count: 0, min: 0, median: 0, p95: 0, p99: 0, max: 0, mean: 0 }
    expect(distribution([])).toEqual(summary)
  })
})

test('waits go from an input to the next update of the view and of the screen', () => {
  const metrics = navigationMetrics(
    recording([
      at(30, 'wheel:received'),
      at(0, 'wheel:received'),
      at(4, 'viewport:changed'),
      at(6, 'render:start'),
      at(10, 'render:end'),
      at(31, 'viewport:changed'),
      at(32, 'render:start'),
      at(52, 'render:end')
    ])
  )
  expect(metrics.eventToViewportMs).toMatchObject({ count: 2, min: 1, max: 4 })
  expect(metrics.eventToRenderEndMs).toMatchObject({ count: 2, min: 10, max: 22 })
  expect(metrics.renderDurationsMs).toMatchObject({ count: 2, mean: 12 })
  expect(metrics).toMatchObject({ durationMs: 52, eventCount: 2, renderCount: 2 })
})

test('late frames count until the last input had the time to show', () => {
  const frames = [0, 8, 25, 60, 111, 500].map((time) => at(time, 'animation:frame'))
  const metrics = navigationMetrics(recording([...frames, at(61, 'wheel:received')]))
  expect(metrics.displayFrameIntervalsMs.count).toBe(4)
  expect(metrics.missedDisplayFrames).toEqual({ over8Ms: 3, over16Ms: 3, over33Ms: 2, over50Ms: 1 })
  expect(metrics.renderGaps.over8Ms).toBe(0)
})

test('the point under the pointer stays in place when a zoom is right', () => {
  const pointer = { clientX: 100, clientY: 100, ctrlKey: true }
  const zoom = { previousPanX: 0, previousPanY: 0, previousZoom: 1, zoom: 1.1, panY: -10 }
  const drift = (panX: number) =>
    navigationMetrics(recording([at(4, 'viewport:changed', { ...zoom, panX })], [pointer]))
      .zoomAnchorDriftPx.max
  expect(drift(-10)).toBe(0)
  expect(drift(-7)).toBe(3)
})

test('a jump is a move of the view between two frames', () => {
  const frames = [
    at(10, 'render:end', { panX: -10, panY: -10 }),
    at(20, 'render:end', { layer: 'tiled-scheduler', panX: 900 }),
    at(30, 'render:end', { panX: -13, panY: -14 })
  ]
  expect(navigationMetrics(recording(frames)).maximumJumpPx).toBe(5)
})

test.each([
  { event: at(40, 'backing:crisp'), wait: 30 },
  { event: at(35, 'tiles:coverage-complete'), wait: 25 },
  { event: at(20, 'render:end', { backingCrisp: true }), wait: 10 },
  { event: at(20, 'render:end', { backingCrisp: true, layer: 'tiled-scheduler' }), wait: null },
  { event: at(5, 'backing:crisp'), wait: null }
])('the canvas is crisp $wait ms after the last input with $event.name', ({ event, wait }) => {
  const metrics = navigationMetrics(recording([at(10, 'wheel:received'), event]))
  expect(metrics.finalInputToCrispMs).toBe(wait)
})

test('the scheduler of tiles and the long tasks are counted apart', () => {
  const frame = { layer: 'tiled-scheduler', mandatoryCompleted: 1, interruptibleCompleted: 3 }
  const metrics = navigationMetrics(
    recording([
      at(33, 'main:long-task', { durationMs: 60 }),
      at(35, 'render:end', { ...frame, maximumJobRenderMs: 1.5, cancelledJobs: 3 }),
      at(36, 'render:end', { ...frame, deadlineOverrunMs: 0.5, cancelledJobs: 1 })
    ])
  )
  expect(metrics.renderCount).toBe(0)
  expect(metrics.longTasks).toEqual({ count: 1, totalMs: 60, maximumMs: 60 })
  expect(metrics.scheduler).toEqual({
    frameCount: 2,
    maximumJobsPerFrame: 4,
    maximumJobRenderMs: 1.5,
    overBudgetJobs: 0,
    maximumDeadlineOverrunMs: 0.5,
    cancelledJobs: 4
  })
})

test('samples in the wrong order, or before the start, are refused', () => {
  const gesture = (...times: number[]) =>
    recording(
      [],
      times.map((timeMs) => ({ timeMs, clientX: 0, clientY: 0 }))
    )
  expect(gesture(0, 1, 1).wheel[0]).toMatchObject({ cancelable: true, ctrlKey: false })
  expect(() => gesture(2, 1)).toThrow('ordered')
  expect(() => gesture(-1)).toThrow()
})
