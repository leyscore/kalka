import { expect, test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'

const editor = useEditor('/')

test('pages and layers each scroll in their own part of the panel', async () => {
  await editor.arrange(
    Array.from({ length: 80 }, (_, index) => box(`Layer ${index + 1}`, 20, 20, index * 2))
  )
  const store = await editorStore(editor.page)
  await store.evaluate((open) => {
    const first = open.state.currentPageId
    for (let number = 2; number <= 41; number++) open.addPage(`Page ${number}`)
    // A new page opens itself.
    return open.switchPage(first)
  })
  await store.dispose()
  await expect(editor.page.getByTestId('layers-item').first()).toHaveText('Layer 80')

  const [pages, layers] = ['pages-scroll', 'layers-scroll'].map((id) => editor.page.getByTestId(id))
  const scrolled = async () => [
    await pages.evaluate((list) => list.scrollTop > 0),
    await layers.evaluate((list) => list.scrollTop > 0)
  ]
  await pages.hover()
  await editor.page.mouse.wheel(0, 600)
  await expect.poll(scrolled).toEqual([true, false])
  await layers.hover()
  await editor.page.mouse.wheel(0, 600)
  await expect.poll(scrolled).toEqual([true, true])
})
