import { expect, test } from '@playwright/test'

import { place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/')

test('⌘F finds text on every page and replaces it in one undo step', async () => {
  const { page } = editor
  const bold = { start: 0, length: 7, style: { fontWeight: 700 } }
  const { Title } = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Card',
      ...place(0, 0, 400, 200),
      holds: [textLayer('Sign up today', { name: 'Title', styleRuns: [bold] })]
    }
  ])
  const footer = await page.evaluate(() => {
    const graph = window.kalka?.getStore?.()?.graph
    const second = graph?.addPage('Second')
    if (!graph || !second) throw new Error('No open document')
    return graph.createNode('TEXT', second.id, { name: 'Footer', text: 'Sign up below' }).id
  })

  await editor.click(600, 500)
  await editor.press('Mod+f')
  const panel = page.getByTestId('find-panel')
  const search = panel.getByRole('searchbox')
  await expect(search).toBeFocused()
  await search.fill('sign up')

  const results = panel.getByTestId('find-result')
  await expect(results).toHaveCount(1)

  // Enter goes to the result: the layer is selected.
  await search.press('Enter')
  await expect(results.first()).toHaveAttribute('aria-current', 'true')
  await expect.poll(() => editor.selection()).toEqual([Title])

  await panel.getByTestId('find-filters-toggle').click()
  await panel
    .getByTestId('find-filters')
    .getByRole('group')
    .first()
    .getByRole('button')
    .nth(1)
    .click()
  await expect(results).toHaveCount(2)

  await panel.getByTestId('find-replace-toggle').click()
  await panel.getByTestId('find-replacement').fill('Start')
  await panel.getByTestId('find-replace-all').click()
  await expect(results).toHaveCount(0)

  const written = () => Promise.all([Title, footer].map((id) => editor.layer(id)))
  expect(await written()).toMatchObject([
    { text: 'Start today', styleRuns: [{ ...bold, length: 5 }] },
    { text: 'Start below', styleRuns: [] }
  ])

  await editor.click(600, 500)
  await editor.press('Mod+z')
  await expect
    .poll(async () => (await written()).map(({ text }) => text))
    .toEqual(['Sign up today', 'Sign up below'])
})
