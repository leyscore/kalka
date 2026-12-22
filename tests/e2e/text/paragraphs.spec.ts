import { expect, test } from '@playwright/test'

import { place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'
import { TextDesk, textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/')
const desk = new TextDesk(editor)
let textId = ''

test.beforeEach(async () => {
  const lines = textLayer('Intro\nOne\nTwo', {
    name: 'Lines',
    ...place(40, 40, 400, 30),
    fontSize: 20,
    textAutoResize: 'HEIGHT'
  })
  const { Lines } = await editor.arrange([
    { type: 'FRAME', name: 'Board', ...place(0, 0, 600, 400), holds: [lines] }
  ])
  textId = Lines
  await editor.page.evaluate((id) => window.kalka?.getStore?.()?.runLayoutForNode(id), Lines)
  await editor.select(Lines)
})

const layer = () => editor.layer(textId)
/** What each line is: plain, bulleted or numbered. */
const lineKinds = async () => (await layer()).listLines.map(({ type }) => type)
const artboard = () => editor.page.locator('iframe[data-kalka-artboard]').contentFrame()

test('line height and letter spacing take a percentage, and keep it with the font size', async () => {
  await desk.setNumber('Line height', '150%')
  await expect.poll(layer).toMatchObject({ lineHeight: 30, lineHeightUnit: 'PERCENT' })

  await desk.setNumber('Letter spacing', '5%')
  await desk.setNumber('Font size', '40')
  await expect.poll(layer).toMatchObject({
    fontSize: 40,
    lineHeight: 60,
    lineHeightUnit: 'PERCENT',
    letterSpacing: 2,
    letterSpacingUnit: 'PERCENT'
  })
})

test('paragraph spacing and the list buttons set the text apart as HTML paragraphs and lists', async () => {
  const details = await desk.details()
  await desk.setNumber('Paragraph spacing', '12', details)
  await details
    .getByRole('group', { name: 'List' })
    .getByRole('button', { name: 'Numbered list' })
    .click()
  await expect.poll(lineKinds).toEqual(['ORDERED', 'ORDERED', 'ORDERED'])
  expect((await layer()).paragraphSpacing).toBe(12)
  await expect(artboard().locator('ol > li')).toHaveCount(3)

  await editor.press('Escape', 'Mod+z')
  await expect.poll(lineKinds).toEqual([])
})

test('typing "- " starts a bulleted item, and Enter on an empty item leaves the list', async () => {
  await desk.open(textId)
  // Every letter is selected at first: typing takes their place.
  for (const line of ['Intro', '- Item', 'Next', '']) {
    await editor.page.keyboard.type(line)
    await editor.press('Enter')
  }
  await editor.page.keyboard.type('After')

  await expect.poll(async () => (await layer()).text).toBe('Intro\nItem\nNext\nAfter')
  expect(await lineKinds()).toEqual(['NONE', 'UNORDERED', 'UNORDERED', 'NONE'])
  await editor.press('Escape')
  await expect(artboard().locator('ul > li')).toHaveCount(2)
})

test('list spacing sets the items of a list apart, and undoes in one step', async () => {
  const details = await desk.details()
  await details
    .getByRole('group', { name: 'List' })
    .getByRole('button', { name: 'Bulleted list' })
    .click()
  const items = artboard().locator('ul > li')
  await expect(items).toHaveCount(3)
  await editor.canvas.waitForRender()
  const { height } = await layer()

  await desk.setNumber('List spacing', '8', details)
  await expect.poll(async () => (await layer()).listSpacing).toBe(8)
  await expect(items.first()).toHaveCSS('margin-bottom', '8px')
  await expect(items.last()).toHaveCSS('margin-bottom', '0px')
  // The text hugs its height, so the two gaps between its three items grow it.
  await expect.poll(async () => (await layer()).height).toBeCloseTo(height + 16, 0)

  await editor.press('Escape', 'Mod+z')
  await expect.poll(async () => (await layer()).listSpacing).toBe(0)
})
