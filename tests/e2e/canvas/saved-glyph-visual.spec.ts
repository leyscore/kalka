import { expect, test } from '@playwright/test'

import type { Fill, GeometryPath, SceneNode, StyleRun } from '@kalka/scene-graph'

import styledGlyphs from '#tests/fixtures/styled-saved-glyphs.json' with { type: 'json' }
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'
import { savedOutline } from '#tests/helpers/vector-network'

const editor = useEditor('/?test&no-chrome&no-rulers')

/** A square where a file keeps the shape of a letter, for what is drawn from it to show. */
const SQUARE: GeometryPath['commandsBlob'] = savedOutline('NONZERO', [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1]
]).commandsBlob

const square = (x: number, fontSize: number) => ({ commandsBlob: SQUARE, x, y: 40, fontSize })

/** What happens to a text after its file was opened, by where it stands in the row. */
const EDITS: Partial<SceneNode>[] = [
  {},
  { fills: [solidPaint(0.8, 0.2, 0.1)] },
  { text: 'Edited' },
  { width: 100 },
  {
    styleRuns: [{ start: 0, length: 2, style: { fills: [solidPaint(0.1, 0.7, 0.2)] } }],
    derivedTextGlyphs: [
      { ...square(4, 24), firstCharacter: 0 },
      { ...square(40, 24), firstCharacter: 2 }
    ]
  }
]

test('letters are drawn as the file has them, until their text or box changes', async () => {
  const row = EDITS.map((_, index) =>
    textLayer('Inter', {
      name: `Text ${index}`,
      x: 40 + index * 150,
      y: 100,
      width: 140,
      height: 60,
      fontFamily: 'Inter',
      fontSize: 32,
      fills: [solidPaint(0.1, 0.2, 0.8)],
      derivedTextGlyphs: [square(4, 32)]
    })
  )
  const ids = await editor.arrange(row)
  for (const [index, edit] of EDITS.entries()) await editor.change(ids[`Text ${index}`], edit)
  const keepsLetters = EDITS.map(async (_, index) => {
    return (await editor.layer(ids[`Text ${index}`])).derivedTextGlyphs !== null
  })
  // New words and a new width need letters of their own; a color does not.
  expect(await Promise.all(keepsLetters)).toEqual([true, true, false, false, true])

  // Real letters of a file, where one shape stands for `ffi` and colors change inside a word.
  await editor.arrange([
    textLayer(styledGlyphs.text, {
      ...styledGlyphs,
      x: 40,
      y: 220,
      fills: styledGlyphs.fills as Fill[],
      styleRuns: styledGlyphs.styleRuns as StyleRun[],
      derivedTextGlyphs: styledGlyphs.derivedTextGlyphs.map((glyph) => ({
        ...glyph,
        commandsBlob: new Uint8Array(glyph.commandsBlob)
      }))
    })
  ])
  await expectPicture(editor, 'saved-glyph-authority')
})
