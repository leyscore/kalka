import { expect, test } from 'bun:test'

import { INK, solid, withStage } from '#core-tests/helpers/canvas/stage'

import { fontManager } from '#core/text/fonts'

test('a destroyed renderer frees its native objects, once', async () => {
  await withStage(({ renderer }) => {
    const { brushes, pictures, surface } = renderer
    const picture = pictures.get('layer', 0, () => ({
      bounds: new Float32Array([0, 0, 1, 1]),
      draw: () => undefined
    }))
    renderer.destroy()
    expect(renderer.isDestroyed()).toBe(true)
    for (const native of [brushes.fill, brushes.stroke, picture, surface])
      expect(native.isDeleted()).toBe(true)
    expect(() => renderer.destroy()).not.toThrow()
  })
})

test("destroying one renderer leaves another's fonts attached", async () => {
  await withStage(async (stage) => {
    await stage.renderer.loadFonts()
    await withStage(() => undefined)
    expect(fontManager.providerFor(stage.ck)).toBe(stage.renderer.fontProvider)
    stage.add('TEXT', { text: 'Still', width: 100, height: 40, fills: [solid(INK)] })
    expect(stage.draw().inkBox()).not.toEqual([])
  })
})
