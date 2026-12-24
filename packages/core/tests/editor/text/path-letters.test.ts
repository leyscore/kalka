import { beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { loadInter, textLayer } from '#core-tests/helpers/text'

import type { SceneNode } from '@kalka/scene-graph'

import { pathTextEditChanges } from '#core/editor/text/path-edit'
import { getGlyphOutlineMetricsSync } from '#core/text/opentype'

beforeAll(async () => {
  await loadInter()
})

const letter = (x: number) => ({
  commandsBlob: new Uint8Array(4),
  x,
  y: 50,
  fontSize: 40,
  rotation: 0
})

/** "AB" at 40 px on a straight line across a box 400 wide, its first letter at 50. */
function onLine(props: Partial<SceneNode> = {}): SceneNode {
  const straight = { tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
  return textLayer('AB', {
    width: 400,
    height: 100,
    fontFamily: 'Inter',
    fontSize: 40,
    textPathBox: { x: 0, y: 0, width: 400, height: 100 },
    textPathData: {
      network: {
        vertices: [0, 400].map((x) => ({ x, y: 50 })),
        segments: [{ start: 0, end: 1, ...straight }],
        regions: []
      },
      normalizedSize: { x: 400, y: 100 },
      tValue: 0,
      forward: true
    },
    derivedTextGlyphs: [letter(50), letter(90)],
    ...props
  })
}

const lettersOf = (layer: SceneNode, changes: Partial<SceneNode>) =>
  expectDefined(pathTextEditChanges(layer, changes).derivedTextGlyphs)

describe('letters of text on a path, once its text changes', () => {
  test('are drawn anew from the font, one after another on the line', () => {
    const changes = pathTextEditChanges(onLine(), { text: 'Edited' })
    const letters = expectDefined(changes.derivedTextGlyphs)

    expect(changes.strokeGeometry).toEqual([])
    expect(letters).toHaveLength(6)
    for (const [index, { x, y, commandsBlob }] of letters.entries()) {
      expect(x).toBeGreaterThan(letters[index - 1]?.x ?? 0)
      expect(y).toBeCloseTo(50, 3)
      expect(commandsBlob.length).toBeGreaterThan(4)
    }
  })

  test('are spaced by the letter spacing', () => {
    const lastX = (letterSpacing: number) =>
      expectDefined(lettersOf(onLine({ letterSpacing }), { text: 'ABCD' }).at(-1)).x
    // Three letters come before the last of four.
    expect(lastX(20) - lastX(0)).toBeCloseTo(3 * 20, 0)
  })

  test('take the size changed with the text', () => {
    const letters = lettersOf(onLine(), { text: 'Hi', fontSize: 48 })
    expect(letters.map(({ fontSize }) => fontSize)).toEqual([48, 48])
  })

  test.each([
    ['blank text', { text: '  ' }, { derivedTextGlyphs: null, strokeGeometry: [] }],
    ['a change of something else', { fontSize: 12 }, {}],
    ['a font that is not loaded', { text: 'Hi', fontFamily: 'No Such Font' }, {}]
  ])('with %s, change to %p', (_what, changes, expected) => {
    expect(pathTextEditChanges(onLine(), changes)).toEqual(expected)
  })

  test('are left alone in text that is on no path', () => {
    const plain = onLine({ textPathData: null, textPathBox: null })
    expect(pathTextEditChanges(plain, { text: 'Edited' })).toEqual({})
    expect(pathTextEditChanges(plain, { text: '' })).toEqual({})
    expect(pathTextEditChanges(undefined, { text: 'Edited' })).toEqual({})
  })
})

test('the font places each letter past the one before it', () => {
  const places = expectDefined(
    getGlyphOutlineMetricsSync('AV ffi', { family: 'Inter', style: 'Regular', size: 40 })
  ).map(({ x }) => x)
  expect(places.length).toBeGreaterThan(3)
  expect(new Set(places).size).toBe(places.length)
  expect(places).toEqual(places.toSorted((a, b) => a - b))
})
