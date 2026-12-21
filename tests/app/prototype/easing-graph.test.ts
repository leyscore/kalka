import { expect, test } from 'bun:test'

import {
  bendBezier,
  bezierPath,
  boundedBezier,
  GRAPH,
  graphX,
  graphY
} from '@/components/prototype/action/easing-graph'

const curve = { x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 }

test('a dragged handle lands on the point it is dropped at, however large the graph is drawn', () => {
  const area = { left: 100, top: 50, width: GRAPH.width * 2, height: GRAPH.height * 2 }
  const at = { clientX: 100 + graphX(0.6) * 2, clientY: 50 + graphY(0.3) * 2 }

  expect(bendBezier(curve, 1, at, area)).toEqual({ ...curve, x1: 0.6, y1: 0.3 })
  expect(bendBezier(curve, 2, at, area)).toEqual({ ...curve, x2: 0.6, y2: 0.3 })
})

test('time stays within the animation while progress may overshoot', () => {
  expect(boundedBezier({ x1: -1, y1: -0.5, x2: 3, y2: 9 })).toEqual({
    x1: 0,
    y1: -0.5,
    x2: 1,
    y2: 2
  })
})

test('the curve runs from the start of the animation to its end', () => {
  const path = bezierPath(curve)
  expect(path.startsWith(`M${graphX(0)},${graphY(0)} `)).toBe(true)
  expect(path.endsWith(` ${graphX(1)},${graphY(1)}`)).toBe(true)
})
