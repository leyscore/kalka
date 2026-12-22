import { expect, test } from 'bun:test'

import { BLUE, RED, solidPaint } from '#fig-tests/helpers/records'
import {
  resolveGeometryPaths,
  resolveStyleOverrideFills,
  ExportSession,
  writeLayer
} from '#fig/node-change/index'

import { SceneGraph } from '@kalka/scene-graph'
import { scaleGeometryPaths } from '@kalka/scene-graph/copy'

// The paths of a vector can each have their own paints. A file has them in a table of styles, by
// numbers that mean nothing outside the file.

/** The bytes of a command: its number in the file, then its coordinates. */
const command = (code: number, ...coordinates: number[]) =>
  Uint8Array.of(code, ...new Uint8Array(Float32Array.of(...coordinates).buffer))
const pointAt = (x: number, y = 0) => command(1, x, y)
const windingRule = 'NONZERO' as const

test('a path read from a file has the paints of its style, and not its number', () => {
  const styles = resolveStyleOverrideFills([
    { styleID: 4, fillPaints: [solidPaint(RED)] },
    { styleID: 7, handleMirroring: 'ANGLE' }
  ])
  const saved = [4, 0].map((styleID, commandsBlob) => ({ windingRule, commandsBlob, styleID }))
  const [red, plain] = resolveGeometryPaths(saved, [pointAt(0), pointAt(10)], styles)
  expect(red.fills?.map(({ color }) => color)).toEqual([RED])
  expect(red).not.toHaveProperty('styleID')
  expect(plain.fills).toBeUndefined()
})

test('paths are written with a style for each that has its own paints', () => {
  const graph = new SceneGraph()
  const colours = [RED, BLUE, null]
  const vector = graph.createNode('VECTOR', graph.getPages()[0].id, {
    vectorNetwork: null,
    fills: [solidPaint({ r: 0.5, g: 0.5, b: 0.5, a: 1 })],
    fillGeometry: colours.map((color, index) => {
      const path = { windingRule, commandsBlob: pointAt(index * 25) }
      return color ? { ...path, fills: [solidPaint(color)] } : path
    })
  })
  const page = { sessionID: 1, localID: 1 }
  const [record] = writeLayer(new ExportSession(graph, [], { value: 2 }), vector, page, 0)
  expect(record.fillGeometry?.map(({ styleID }) => styleID)).toEqual([1, 2, undefined])
  expect(record.vectorData).toMatchObject({
    styleOverrideTable: [
      { styleID: 1, fillPaints: [{ color: RED }] },
      { styleID: 2, fillPaints: [{ color: BLUE }] }
    ]
  })
})

test('paths made larger have paints of their own, and all their points further', () => {
  // A curve with one handle, that Kalka itself does not write.
  const curve = command(3, 2, 3, 4, 5)
  const paths = [
    { windingRule, commandsBlob: pointAt(4, 5), fills: [solidPaint({ ...RED })] },
    { windingRule, commandsBlob: curve }
  ]
  const larger = scaleGeometryPaths(paths, 2, 3)
  const coordinates = larger.map(({ commandsBlob }) => [
    ...new Float32Array(commandsBlob.slice(1).buffer)
  ])
  expect(coordinates).toEqual([
    [8, 15],
    [4, 9, 8, 15]
  ])
  expect(larger[0].fills).toEqual(paths[0].fills)
  expect(larger[0].fills?.[0]).not.toBe(paths[0].fills?.[0])
  expect(larger[0].fills?.[0].color).not.toBe(paths[0].fills?.[0].color)
})
