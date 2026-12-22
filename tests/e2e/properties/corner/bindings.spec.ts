import { expect, test } from '@playwright/test'

import { PanelBench } from '#tests/helpers/panel'
import { propertyField, propertySection } from '#tests/helpers/properties'

const CORNERS = [
  'topLeftRadius',
  'topRightRadius',
  'bottomRightRadius',
  'bottomLeftRadius'
] as const
const TOKEN = 'Radius/shared'

/** The same value for each of the four corners. */
const each = <Value>(value: Value) =>
  Object.fromEntries(CORNERS.map((corner) => [corner, value])) as Record<
    (typeof CORNERS)[number],
    Value
  >

test('collapsed equivalent corners preserve their shared token through expansion and edits', async ({
  page
}) => {
  const bench = await new PanelBench(page).open('/')
  const token = await bench.ask(({ editor, with: name }) => {
    const { id } = editor.graph.createCollection('Corners')
    return editor.graph.createVariable(name, 'FLOAT', id, 12).id
  }, TOKEN)
  const frame = await bench.inspect({
    type: 'FRAME',
    x: 100,
    y: 100,
    width: 160,
    height: 120,
    cornerRadius: 0,
    independentCorners: true,
    ...each(12),
    boundVariables: each(token)
  })

  const appearance = propertySection(page, 'Appearance')
  const field = propertyField(page, 'cornerRadius')
  const input = field.getByRole('spinbutton', { name: 'Radius', exact: true })
  const separate = appearance.getByRole('button', { name: 'Independent corner radii' })
  const badge = (of = field) => of.getByText(TOKEN, { exact: true })
  const corners = async () => {
    const layer = await bench.read(frame, 'boundVariables', 'independentCorners', ...CORNERS)
    return CORNERS.map((corner) => ({
      radius: layer[corner],
      token: layer.boundVariables[corner],
      independent: layer.independentCorners
    }))
  }
  const following = CORNERS.map(() => ({ radius: 12, token, independent: true }))
  const typed = CORNERS.map(() => ({ radius: 24, token: undefined, independent: false }))

  await expect(badge()).toBeVisible()
  if (process.platform === 'darwin')
    await expect(appearance).toHaveScreenshot('shared-corner-token.png')
  expect(await corners()).toEqual(following)

  await separate.click()
  for (const corner of CORNERS) await expect(badge(propertyField(page, corner))).toBeVisible()
  expect(await corners()).toEqual(following)
  await separate.click()
  await expect(badge()).toBeVisible()

  /** Opens the one field to edit, does as told, and says what the corners are after. */
  const edit = async (act: () => Promise<void>) => {
    await field.click({ position: { x: 40, y: 13 } })
    await act()
    return corners()
  }
  const passThrough = async () => {
    await expect(input).toHaveValue('12')
    await input.press('Tab')
  }
  expect(await edit(passThrough)).toEqual(following)
  expect(await edit(() => bench.type(input, '18', 'Escape'))).toEqual(following)
  await expect(badge()).toBeVisible()
  expect(await edit(() => bench.type(input, '24'))).toEqual(typed)

  await bench.canvas.undo()
  await expect(badge()).toBeVisible()
  expect(await corners()).toEqual(following)
  await bench.canvas.redo()
  expect(await corners()).toEqual(typed)
  bench.canvas.assertNoErrors()
})
