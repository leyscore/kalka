import { afterEach, describe, expect, test } from 'bun:test'

import { far, grab, release, square } from '#vue-tests/shared/input/resizing'
import { setStage, strikeStages, type Sketch, type Stage } from '#vue-tests/shared/input/stage'
import { reactive } from 'vue'

import { exportFigFile } from '@kalka/core/io'
import { layoutPathTextFromAdvances } from '@kalka/core/text'
import { parseFigBuffer } from '@kalka/fig'
import type { DerivedTextGlyph, SceneNode, Stroke } from '@kalka/scene-graph'
import { geometryBlobBounds } from '@kalka/scene-graph'
import { parseSVGPath } from '@kalka/scene-graph/parse-path'

afterEach(strikeStages)

const outside: Stroke = {
  type: 'SOLID',
  color: { r: 1, g: 1, b: 1, a: 1 },
  opacity: 1,
  visible: true,
  weight: 4,
  align: 'OUTSIDE'
}

const BOX = { x: 0, y: 0, width: 256, height: 256 }
const CIRCLE = {
  network: parseSVGPath('M228 128A100 100 0 0 1 28 128A100 100 0 0 1 228 128Z'),
  normalizedSize: { x: 256, y: 256 },
  tValue: 0.25,
  forward: false
}

function lettersOnCircle(): DerivedTextGlyph[] {
  const { commandsBlob } = square(1)
  const letters = Array.from({ length: 3 }, () => ({ commandsBlob, fontSize: 40, advance: 0.6 }))
  const placed = layoutPathTextFromAdvances(
    CIRCLE,
    BOX,
    { anchor: CIRCLE.tValue, offset: 0 },
    letters
  )
  if (!placed) throw new Error('The circle took no letters')
  return placed
}

/** Three letters on a circle, with the outline of their stroke baked as a file has it. */
const onCircle = (props: Partial<SceneNode> = {}): Sketch => [
  'TEXT',
  [0, 0, 256, 256],
  {
    text: 'abc',
    strokes: [outside],
    strokeGeometry: [square(256)],
    textPathBox: BOX,
    textPathData: CIRCLE,
    derivedTextGlyphs: lettersOnCircle(),
    ...props
  }
]

function lettersOf({ layer }: Stage): DerivedTextGlyph[] {
  const { derivedTextGlyphs } = layer('text')
  if (!derivedTextGlyphs) throw new Error('The text lost its letters')
  return derivedTextGlyphs
}

const moved = (letters: DerivedTextGlyph[]) => {
  const before = lettersOnCircle()
  return letters.some((letter, index) => far(letter, before[index]) > 1)
}

describe('text on a path, made twice as wide', () => {
  const ways: [string, string, Record<string, Sketch>][] = [
    ['by its own handle', 'text', { text: onCircle() }],
    ['by its group', 'group', { group: ['GROUP', [0, 0, 256, 256], {}, { text: onCircle() }] }]
  ]
  test.each(ways)(
    '%s, takes new places on the wider path at the size it had',
    (_, resized, sketches) => {
      const s = setStage(sketches)
      release(s, grab(s, resized), [256, 0])

      const text = s.layer('text')
      expect(text).toMatchObject({ width: 512, height: 256, strokes: [{ weight: 4 }] })
      expect(text.textPathBox).toEqual({ ...BOX, width: 512 })
      const letters = lettersOf(s)
      expect(letters).toHaveLength(3)
      expect(moved(letters)).toBe(true)
      for (const { fontSize, scaleX, scaleY } of letters)
        expect({ fontSize, scaleX, scaleY }).toEqual({
          fontSize: 40,
          scaleX: undefined,
          scaleY: undefined
        })
      // The baked outline shows the old places: the renderer draws it again from the letters.
      expect(text.strokeGeometry).toEqual([])
      expect(() => structuredClone([text, s.layer(resized)])).not.toThrow()
    }
  )

  test('is saved where it now is, not where the file it came from had it', async () => {
    const s = setStage({ text: onCircle() })
    const { source } = s.layer('text')
    const bytes = (path: { commandsBlob: Uint8Array }) => ({ __kalkaFigmaBlob: path.commandsBlob })
    const fromFile = {
      derivedTextData: {
        glyphs: lettersOf(s).map(({ x, y, fontSize, rotation = 0, ...letter }) => ({
          commandsBlob: bytes(letter),
          position: { x, y },
          fontSize,
          rotation
        }))
      },
      strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: bytes(square(256)) }]
    }
    const fig = { ...source.fig, rawNodeFields: { ...source.fig.rawNodeFields, ...fromFile } }
    s.editor.graph.setNodeFieldsRaw(s.id('text'), { source: { ...source, id: '1:2', fig } })
    release(s, grab(s, 'text'), [256, 0])

    const file = await exportFigFile(s.editor.graph)
    const saved = parseFigBuffer(file.slice().buffer).nodeChanges.find(
      ({ type }) => type === 'TEXT_PATH'
    )
    expect(saved).toBeDefined()
    expect(saved?.strokeGeometry).toBeUndefined()
    const letters = lettersOf(s)
    expect(moved(letters)).toBe(true)
    expect(saved?.derivedTextData?.glyphs).toMatchObject(
      letters.map(({ x, y }) => ({
        position: { x: expect.closeTo(x, 2), y: expect.closeTo(y, 2) }
      }))
    )
  })
})

describe('letters without a path to follow', () => {
  const inGroup = () => {
    const letter = { ...square(1), x: 100, y: 50, fontSize: 80, rotation: -1.5 }
    const text: Sketch = [
      'TEXT',
      [0, 0, 200, 200],
      {
        text: 'A',
        strokes: [outside],
        strokeGeometry: [square(200)],
        derivedTextGlyphs: [letter]
      }
    ]
    return setStage({ group: ['GROUP', [0, 0, 200, 200], {}, { text }] })
  }

  test('are scaled with their group, and so are their stroke and its outline', () => {
    const s = inGroup()
    release(s, grab(s, 'group'), [-100, -100])

    const text = s.layer('text')
    expect(text).toMatchObject({ width: 100, height: 100, strokes: [{ weight: 2 }] })
    // Left as it was, the outline would look much too thick around the smaller letters.
    expect(geometryBlobBounds(text.strokeGeometry)).toEqual({ x: 0, y: 0, width: 100, height: 100 })
    expect(lettersOf(s)).toMatchObject([
      { x: 50, y: 25, fontSize: 80, scaleX: 0.5, scaleY: 0.5, rotation: -1.5 }
    ])
  })

  test('can still be copied when the app kept the drag in a Vue ref', () => {
    const s = inGroup()
    release(s, reactive(grab(s, 'group')), [-100, -100])
    expect(() => structuredClone([s.layer('group'), s.layer('text')])).not.toThrow()
  })
})

test('a preview of another size leaves the letters of text on a path', () => {
  const s = setStage({ text: onCircle() })
  s.editor.graph.updateNodePreview(s.id('text'), { width: 128, height: 200 })
  expect(lettersOf(s)).toEqual(lettersOnCircle())
  expect(s.layer('text').textPathData).toEqual(CIRCLE)
})
