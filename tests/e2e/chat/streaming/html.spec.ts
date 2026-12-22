import { expect, test } from '#tests/helpers/chat/fixture'

const NOTHING_CHANGED = { children: [], undo: false }

test('a page is styled while it is written, then is one edit to undo', async ({
  artboard,
  draw,
  page
}) => {
  const drawing = await draw({
    html: '<style>.card{color:#123456;width:320px;height:120px}</style><div class="card">First draft</div>',
    placement: { x: 80, y: 80 },
    holdAfter: ['>First', '</div>']
  })
  const draft = page.locator('iframe[data-kalka-ghost]')
  const word = draft.contentFrame().getByText('First')
  await expect(word).toHaveCSS('color', 'rgb(18, 52, 86)')
  await expect(draft).toHaveCSS('left', '80px')

  // The canvas can still be zoomed over the draft.
  await word.hover({ position: { x: 10, y: 10 }, force: true })
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -100)
  await page.keyboard.up('Control')
  const store = await artboard.store()
  await expect.poll(() => store.evaluate(({ state }) => state.zoom)).toBeGreaterThan(1)

  expect(await artboard.document()).toEqual(NOTHING_CHANGED)
  await drawing.next()
  await expect(draft.contentFrame().getByText('First draft')).toBeVisible()
  expect(await artboard.document()).toEqual(NOTHING_CHANGED)

  await drawing.commit()
  await expect(draft).toHaveCount(0)
  expect(await artboard.document()).toEqual({ children: [expect.any(String)], undo: true })
  const layer = page.locator('iframe[data-kalka-artboard]').contentFrame()
  await expect(layer.getByText('First draft')).toBeVisible()
  await artboard.undo()
  expect(await artboard.document()).toEqual(NOTHING_CHANGED)
})

test('a page under way runs nothing and loads nothing, and goes when the provider gives up', async ({
  artboard,
  configuredChat: chat,
  draw,
  page
}) => {
  await expect(chat.input).toBeVisible()
  const loaded: string[] = []
  await page.route('https://draft.invalid/**', async (route) => {
    loaded.push(route.request().url())
    await route.abort()
  })
  const drawing = await draw({
    html: `<style>div{background:url(https://draft.invalid/bg)}</style>
      <iframe src="https://draft.invalid/embed"></iframe><script>document.body.remove()</script>
      <img src="https://draft.invalid/image" onerror="document.body.remove()">
      <div>Unfinished</div>`,
    holdAfter: ['Unfinished'],
    refused: true
  })
  const draft = page.locator('iframe[data-kalka-ghost]')
  await expect(draft.contentFrame().getByText('Unfinished')).toBeVisible()
  const active = draft.contentFrame().locator('iframe, script, [onerror], [src]')
  await expect(active).toHaveCount(0)

  await drawing.finish()
  await expect(draft).toHaveCount(0)
  expect(loaded).toEqual([])
  expect(await artboard.document()).toEqual(NOTHING_CHANGED)
})
