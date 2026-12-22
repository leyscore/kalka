import { expect, test } from 'bun:test'

import { box, exported } from '#core-tests/helpers/canvas/exported'
import { INK, solid, withStage } from '#core-tests/helpers/canvas/stage'

test('a text drawn from its saved glyphs is underlined up to the last of them', async () => {
  const { drawing } = await withStage((stage) => {
    // No font has these letters, so the glyphs that the file saved are drawn.
    stage.renderer.nodeFontReadiness = () => 'exhausted'
    const glyph = { commandsBlob: box(0, 0, 1, 1), x: 2, y: 12, fontSize: 10, advance: 10 }
    const text = stage.add('TEXT', {
      text: 'x',
      width: 40,
      height: 24,
      textDecoration: 'UNDERLINE',
      derivedTextGlyphs: [glyph],
      fills: [solid(INK)]
    })
    return exported(stage, [text], { trimTransparent: false })
  })
  const underlined = (x: number) => drawing.alpha(x, 15) > 0 || drawing.alpha(x, 16) > 0

  expect(underlined(8)).toBeTrue()
  expect(underlined(30)).toBeFalse()
})
