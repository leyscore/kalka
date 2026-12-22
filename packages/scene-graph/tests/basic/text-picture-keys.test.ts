import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

/** Changes how letters are chosen or placed: their glyphs, and so the picture of the text. */
const SHAPING = [
  'text',
  'styleRuns',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'italic',
  'lineHeight',
  'letterSpacing',
  'textCase',
  'textDirection',
  'textAlignHorizontal',
  'textAlignVertical'
]
/** Changes the picture alone. The size counts as well, for texts that keep their glyphs. */
const PAINTING = ['fills', 'textDecoration', 'width', 'height']
const NEITHER = ['x', 'y', 'rotation', 'opacity', 'visible', 'name']

test.each([
  ['the picture', SceneGraph.TEXT_PICTURE_KEYS, [...SHAPING, ...PAINTING], NEITHER],
  [
    'the glyphs',
    SceneGraph.GLYPH_AFFECTING_KEYS,
    [...SHAPING, 'fontVariations', 'fontFeatures'],
    [...PAINTING, 'x', 'y']
  ]
])('%s of a text depends on some fields only', (_, keys, among, not) => {
  expect(among.filter((field) => !keys.has(field))).toEqual([])
  expect(not.filter((field) => keys.has(field))).toEqual([])
})
