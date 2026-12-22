import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test')

const PAGE = `<div data-kalka-name="Page" style="width: 400px; padding: 40px; display: flex; flex-direction: column; background: #eee">
  <div style="height: 120px; background: #fff"></div>
</div>`

test('dragging the bottom edge of a written page makes it taller and keeps its padding', async () => {
  await editor.page.evaluate(
    (html) => window.kalka?.test?.automation?.('tool', { name: 'write_html', args: { html } }),
    PAGE
  )
  await editor.canvas.waitForRender()
  const page = () =>
    editor.page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const layer = store?.graph.getChildren(store.state.currentPageId).at(-1)
      if (!store || !layer) throw new Error('No page was written')
      const { id, x, y, width, height, paddingBottom } = layer
      const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
      const drawn = frame?.contentDocument?.querySelector(`[data-kalka-id="${id}"]`)
      const box = drawn?.getBoundingClientRect()
      return {
        id,
        x,
        y,
        width,
        height,
        paddingBottom,
        drawn: box && { width: box.width, height: box.height }
      }
    })
  const before = await page()
  await editor.select(before.id)

  const from = await editor.spot(before.x + before.width / 4, before.y + before.height - 1)
  await editor.page.mouse.move(from.x, from.y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(from.x, from.y + 30, { steps: 5 })
  await editor.page.mouse.up()
  await editor.canvas.waitForRender()

  const after = await page()
  expect(after.height).toBeGreaterThan(before.height + 20)
  expect(after).toMatchObject({ width: before.width, paddingBottom: before.paddingBottom })
  // The page itself, which the canvas shows, is as large as its layer.
  expect(after.drawn).toEqual({ width: after.width, height: after.height })
  await editor.press('Mod+z')
  await expect.poll(async () => (await page()).height).toBe(before.height)
})
