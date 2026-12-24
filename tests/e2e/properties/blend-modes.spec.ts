import { expect, test } from '@playwright/test'

import { shadow, solid, usePanel } from '#tests/helpers/panel'
import { propertySection } from '#tests/helpers/properties'

/** Two rectangles, each following a fill style and an effect style the document lacks. */
let pair: string[] = []

const bench = usePanel('/', async (opened) => {
  pair = await opened.sketch(
    ...[160, 360].map((x) => ({
      type: 'RECTANGLE' as const,
      x,
      y: 160,
      width: 160,
      height: 100,
      fills: [{ ...solid(0.85, 0.2, 0.15), blendMode: 'NORMAL' as const }],
      fillStyleId: '1:10',
      effects: [shadow({ radius: 8, blendMode: 'NORMAL' })],
      effectStyleId: '1:11'
    }))
  )
  await opened.select(pair[0])
})

const section = (name: string) => propertySection(bench().page, name)
const blend = (name: string, mode: string) =>
  bench().choose(section(name).getByRole('combobox', { name: 'Blend mode' }), mode)
/** A fill keeps its blend mode in its picker, until it has one of its own. */
async function blendFill(mode: string) {
  const { page } = bench()
  await section('Fill').getByTestId('fill-picker-swatch').click()
  await bench().choose(page.getByTestId('fill-picker-blend-mode'), mode)
  await page.keyboard.press('Escape')
}
const fillBlends = async (ids = pair) =>
  (await bench().readAll(ids, 'fills')).map(({ fills }) => fills[0].blendMode)

test('edits fill and effect blend modes after detaching their styles, with undo', async () => {
  const { canvas, page } = bench()
  const [first] = pair
  // An applied style stands in for its paints, as in Figma: detaching it shows them to edit.
  await page.getByTestId('fill-style-detach').click()
  expect(await bench().read(first, 'fillStyleId')).toEqual({ fillStyleId: null })
  await blendFill('Multiply')
  expect(await fillBlends([first])).toEqual(['MULTIPLY'])
  await canvas.undo()
  expect(await fillBlends([first])).toEqual(['NORMAL'])
  expect(await bench().read(first, 'fillStyleId')).toEqual({ fillStyleId: null })

  await page.getByTestId('effect-style-detach').click()
  await section('Effects').getByRole('button', { name: 'Expand effect settings' }).click()
  await blend('Effects', 'Screen')
  const { effects, effectStyleId } = await bench().read(first, 'effects', 'effectStyleId')
  expect([effects[0].blendMode, effectStyleId]).toEqual(['SCREEN', null])
  await expect(section('Effects')).toHaveScreenshot('effect-blend-mode.png')
})

test('batches fill blend modes across a compatible selection', async () => {
  await bench().set(pair[1], { fillStyleId: null })
  await bench().select(...pair)
  await blendFill('Overlay')
  expect(await fillBlends()).toEqual(['OVERLAY', 'OVERLAY'])
  await bench().canvas.undo()
  expect(await fillBlends()).toEqual(['NORMAL', 'NORMAL'])
})
