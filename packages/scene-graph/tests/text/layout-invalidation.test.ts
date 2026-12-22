import { describe, expect, test } from 'bun:test'

import { copyStyleRuns, type SceneNode } from '@kalka/scene-graph'
import { scaledGeometryChanges } from '@kalka/scene-graph/resize'

import { at, stage, text } from '../helpers/stage'

type Fields = Partial<SceneNode>

const GLYPHS = [{ commandsBlob: new Uint8Array([0]), x: 0, y: 10, fontSize: 12 }]
const LAYOUT = { width: 67, height: 24 }

/** A text laid out by the file it is from, and ways to change it. */
function imported(fields: Fields = {}) {
  const s = stage(
    text('Text', { text: 'Text', derivedTextGlyphs: GLYPHS, derivedLayout: LAYOUT, ...fields })
  )
  const id = s.id('Text')
  return {
    node: s.layer('Text'),
    edit: (changes: Fields) => s.graph.updateNode(id, changes),
    preview: (changes: Fields) => s.graph.updateNodePreview(id, changes)
  }
}

describe('the glyphs saved with a text', () => {
  const changes: Fields[] = [
    { fontVariations: [{ axis: 'wght', value: 600 }] },
    { fontFeatures: [{ tag: 'liga', enabled: false }] },
    { textAlignHorizontal: 'RIGHT' },
    { textAlignVertical: 'BOTTOM' },
    { height: 80 },
    { width: 120 },
    { textAutoResize: 'HEIGHT' },
    { maxLines: 2 }
  ]
  test.each(changes)('are dropped by %p, unless new ones come with it', (change) => {
    const { node, edit } = imported()
    edit(change)
    expect(node.derivedTextGlyphs).toBeNull()
    edit({ ...change, derivedTextGlyphs: GLYPHS })
    expect(node.derivedTextGlyphs).toEqual(GLYPHS)
  })

  test('are dropped by a resize, except on a path, where they stretch', () => {
    for (const [rotation, scaleX] of [
      [0, undefined],
      [-0.5, 2]
    ]) {
      const { node, edit } = imported({
        ...at(0, 0, 100, 20),
        derivedTextGlyphs: GLYPHS.map((glyph) => ({ ...glyph, rotation }))
      })
      edit({
        width: 200,
        ...scaledGeometryChanges(node, { width: 100, height: 20 }, { width: 200, height: 20 })
      })
      expect(node.derivedTextGlyphs?.[0].scaleX).toBe(scaleX)
      expect(node.derivedTextGlyphs === null).toBe(scaleX === undefined)
    }
  })
})

describe.each(['edit', 'preview'] as const)('an %s of a text', (kind) => {
  test('that sets what it has keeps its glyphs', () => {
    const text = imported()
    const { width, height, styleRuns } = text.node
    text[kind]({ width, height, styleRuns: copyStyleRuns(styleRuns) })
    expect(text.node.derivedTextGlyphs).toEqual(GLYPHS)
  })

  test('drops the saved size if it changes the letters and brings no other', () => {
    const text = imported()
    text[kind]({ opacity: 0.5 })
    expect(text.node.derivedLayout).toEqual(LAYOUT)

    const wider = { ...LAYOUT, width: 120 }
    text[kind]({ text: 'Replacement', derivedLayout: wider })
    expect(text.node.derivedLayout).toEqual(wider)
    text[kind]({ fontSize: 20 })
    expect(text.node.derivedLayout).toBeNull()
  })
})
