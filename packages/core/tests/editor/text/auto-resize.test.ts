import { afterEach, beforeEach, expect, test } from 'bun:test'

import { keepStoredLayout } from '#core-tests/helpers/layout'
import { doAndUndo, stage, words } from '#core-tests/helpers/stage'

import { setTextMeasurer } from '@kalka/core/layout'
import type { SceneNode } from '@kalka/scene-graph'

// Text is measured here by a rule, and no browser lays it out after that: as wide as four of its
// letters, unless its width is set, and as high as its line.
let letLayoutRun: () => void
beforeEach(() => {
  letLayoutRun = keepStoredLayout()
  setTextMeasurer(({ fontSize, lineHeight, textAutoResize, width }) => ({
    width: textAutoResize === 'HEIGHT' ? width : fontSize * 4,
    height: lineHeight ?? fontSize * 2
  }))
})
afterEach(() => {
  setTextMeasurer(null)
  letLayoutRun()
})

function label(look: Partial<SceneNode>) {
  const { editor, id, layer } = stage([
    words('Label', { text: 'Text', width: 120, height: 20, fontSize: 10, ...look })
  ])
  return {
    editor,
    edit: (changes: Partial<SceneNode>) => editor.updateNode(id('Label'), changes),
    editWithUndo: (changes: Partial<SceneNode>) =>
      editor.updateNodeWithUndo(id('Label'), changes, 'Edit'),
    layer: () => layer('Label'),
    size: () => [layer('Label').width, layer('Label').height]
  }
}

const cases: [SceneNode['textAutoResize'], Partial<SceneNode>, size: [number, number]][] = [
  ['HEIGHT', { lineHeight: 48 }, [120, 48]],
  ['HEIGHT', { fontSize: 16 }, [120, 32]],
  ['WIDTH_AND_HEIGHT', { fontSize: 16 }, [64, 32]],
  ['WIDTH_AND_HEIGHT', { lineHeight: 48 }, [120, 48]],
  ['NONE', { fontSize: 16, lineHeight: 48 }, [120, 20]]
]
test.each(cases)('text that fits %s given %p is then %p', (textAutoResize, changes, size) => {
  const { edit, layer, size: now } = label({ textAutoResize })
  edit(changes)
  expect(layer()).toMatchObject(changes)
  expect(now()).toEqual(size)
})

test('the size goes back and forth with the edit that made it', () => {
  const { editor, editWithUndo, layer, size } = label({ textAutoResize: 'HEIGHT', lineHeight: 20 })
  const look = () => [layer().lineHeight, ...size()]
  expect(doAndUndo(editor, look, () => editWithUndo({ lineHeight: 48 }))).toEqual([48, 120, 48])
})

// Letters are set along a path again only in a font that is loaded, which this one never is.
test('text on a path loses its path and drawn letters when its words change, not its size', () => {
  const still = { x: 0, y: 0 }
  const ends = [
    { x: 0, y: 100 },
    { x: 200, y: 100 }
  ]
  const segment = { start: 0, end: 1, tangentStart: still, tangentEnd: still }
  const { edit, layer, size } = label({
    fontFamily: 'A font nobody has',
    textAutoResize: 'HEIGHT',
    width: 200,
    height: 200,
    textPathData: {
      network: { vertices: ends, segments: [segment], regions: [] },
      normalizedSize: { x: 200, y: 200 },
      tValue: 0,
      forward: true
    },
    textPathBox: { ...still, width: 200, height: 200 },
    derivedTextGlyphs: ends.map((place) => ({
      ...place,
      commandsBlob: new Uint8Array([1, 0, 0, 0, 0]),
      fontSize: 80
    }))
  })
  edit({ text: 'Texts' })
  const { text, textPathData, derivedTextGlyphs } = layer()
  expect([text, textPathData, derivedTextGlyphs]).toEqual(['Texts', null, null])
  expect(size()).toEqual([200, 200])
})
