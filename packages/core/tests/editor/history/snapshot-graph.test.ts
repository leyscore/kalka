import { expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { paintOf } from '#core-tests/helpers/sketch'
import { frame, stage, words } from '#core-tests/helpers/stage'

import { graphFromPageSnapshot } from '@kalka/core/editor'
import {
  comparePNGs,
  createCanvasKitRasterCodec,
  initCanvasKit,
  renderRegionToImage
} from '@kalka/core/io/formats/raster'

/** A card and the page as it was at any time, in a document of its own. */
function card() {
  const drawn = stage([frame('Card', { width: 120, height: 80 }, words('Label', { text: 'Then' }))])
  const { editor, page, id } = drawn
  return {
    ...drawn,
    paint: (grey: number) => {
      const color = { r: grey, g: grey, b: grey, a: 1 }
      const fills = [paintOf(color)]
      editor.graph.updateNode(id('Card'), { fills })
    },
    remember: () => {
      const snapshot = editor.snapshotPage(page)
      return () => expectDefined(graphFromPageSnapshot(editor.graph, snapshot), 'the past page')
    }
  }
}

test('the page as it was and the page as it is do not touch each other', () => {
  const { editor, id, layer, remember } = card()
  const past = remember()
  editor.graph.updateNode(id('Label'), { text: 'Now' })
  const then = past()
  expect(then.getNode(id('Label'))?.text).toBe('Then')
  then.updateNode(id('Label'), { text: 'Written over' })
  expect(layer('Label').text).toBe('Now')
  expect(past().getNode(id('Label'))?.text).toBe('Then')
})

test('two moments of the page are drawn alike and compared by their pixels', async () => {
  const { page, paint, remember } = card()
  paint(1)
  const white = remember()
  paint(0.3)
  const grey = remember()

  const kit = await initCanvasKit()
  const bounds = { minX: -10, minY: -10, maxX: 130, maxY: 90 }
  const draw = async (moment: typeof white) =>
    expectDefined(
      await renderRegionToImage(kit, { graph: moment(), pageId: page, bounds, scale: 0.5 }),
      'the picture'
    )
  const compare = async (a: typeof white, b: typeof white) =>
    expectDefined(
      comparePNGs(createCanvasKitRasterCodec(kit), await draw(a), await draw(b)),
      'the comparison'
    )

  const same = await compare(white, white)
  expect(same).toMatchObject({ width: 70, height: 50, changedPixels: 0, mask: null })
  // The card covers 60 by 40 of the 70 by 50 pixels.
  const other = await compare(white, grey)
  expect(other.changedPixels).toBeGreaterThan(0.95 * 60 * 40)
  expect(other.changedPixels).toBeLessThan(1.05 * 60 * 40)
  expect(other.mask).toBeInstanceOf(Uint8Array)
})
