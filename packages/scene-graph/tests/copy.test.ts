import { describe, expect, test } from 'bun:test'

import type { Effect, Fill, GeometryPath, Stroke, StyleRun } from '@kalka/scene-graph'
import {
  copyDeep,
  copyEffect,
  copyFill,
  copyFills,
  copyGeometryPaths,
  copyStroke,
  copyStyleRun,
  scaleGeometryPaths
} from '@kalka/scene-graph/copy'

const color = { r: 1, g: 0.32, b: 0, a: 1 }
const solid: Fill = { type: 'SOLID', color, opacity: 1, visible: true }
const gradient: Fill = {
  ...solid,
  type: 'GRADIENT_LINEAR',
  gradientStops: [
    { color, position: 0 },
    { color: { ...color, b: 1 }, position: 1 }
  ],
  gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
}
const stroke: Stroke = { ...gradient, weight: 1, align: 'CENTER', dashPattern: [5, 3] }
const shadow: Effect = {
  type: 'DROP_SHADOW',
  color,
  offset: { x: 4, y: 4 },
  radius: 8,
  spread: 0,
  visible: true
}
const run: StyleRun = { start: 0, length: 5, style: { fontWeight: 700, fills: [solid] } }
/** An outline of one move, then another of the same with no paint of its own. */
const paths: GeometryPath[] = [
  {
    windingRule: 'NONZERO',
    commandsBlob: new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0]),
    fills: [solid]
  },
  { windingRule: 'EVENODD', commandsBlob: new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0]) }
]

/** Every object in a value, itself included. */
function objectsIn(value: unknown): object[] {
  if (typeof value !== 'object' || value === null) return []
  return [value, ...Object.values(value).flatMap(objectsIn)]
}

describe('a copy equals the original and shares none of its objects', () => {
  test.each<[string, unknown, unknown]>([
    ['a color', copyFill(solid), solid],
    ['a gradient', copyFill(gradient), gradient],
    ['a list of fills', copyFills([solid, gradient]), [solid, gradient]],
    ['a stroke', copyStroke(stroke), stroke],
    ['an effect', copyEffect(shadow), shadow],
    ['a style run', copyStyleRun(run), run],
    ['outlines with paints of their own', copyGeometryPaths(paths), paths]
  ])('%s', (_, copy, original) => {
    expect(copy).toEqual(original)
    const originals = new Set(objectsIn(original))
    expect(objectsIn(copy).filter((object) => originals.has(object))).toEqual([])
  })
})

// Without their paints, the outlines of a drawing in several colors would all turn gray.
test('scaled outlines keep the paints they have, and leave the original as it is', () => {
  const [painted, plain] = scaleGeometryPaths(paths, 0.5, 0.5)
  expect(painted.fills).toEqual([solid])
  expect(plain.fills).toBeUndefined()
  expect(painted.commandsBlob).not.toBe(paths[0].commandsBlob)
})

test('a deep copy is what structuredClone makes of a layer, and shares nothing with it', () => {
  const layer = { fills: [gradient], paths, none: undefined, empty: null, by: new Map([['a', 1]]) }
  const copy = copyDeep(layer)
  expect(copy).toStrictEqual(structuredClone(layer))
  const originals = new Set(objectsIn(layer))
  expect(objectsIn(copy).filter((object) => originals.has(object))).toEqual([])
})
