import { expect, test } from 'bun:test'

import { compareRuns } from '../src/compare.ts'
import { navigationMetrics } from '../src/metrics.ts'

const idle = navigationMetrics({
  schemaVersion: 1,
  name: 'idle',
  source: 'synthetic',
  recordedAt: '',
  environment: {},
  initialViewport: { panX: 0, panY: 0, zoom: 1 },
  wheel: [],
  trace: []
})

test('a comparison gives the difference and the ratio of each measure', () => {
  const run = (jump: number, crisp: number | null) => ({
    ...idle,
    maximumJumpPx: jump,
    finalInputToCrispMs: crisp
  })
  expect(compareRuns(run(10, 40), run(15, null))).toMatchObject({
    maximumJumpPx: { baseline: 10, candidate: 15, delta: 5, ratio: 1.5 },
    finalInputToCrispMs: { baseline: 40, candidate: null, delta: null, ratio: null },
    renderP95Ms: { baseline: 0, candidate: 0, delta: 0, ratio: null }
  })
})
