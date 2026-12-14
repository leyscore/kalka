import { expect, test } from '#tests/helpers/chat/fixture'
import { documentState, setupCanvas } from '#tests/helpers/chat/render-preview'
import { installRenderStream } from '#tests/helpers/chat/render-stream'

test('shows local HTML and CSS in progress, then commits one undoable edit', async ({
  configuredChat: chat
}) => {
  await setupCanvas(chat.page)
  const stream = await installRenderStream(chat.page, {
    html: '<style>.card{color:#123456;width:320px;height:120px}</style><div class="card">First draft</div>',
    placement: { x: 80, y: 80 },
    pauseAfter: ['>First', '</div>']
  })
  const frame = chat.page.locator('iframe[data-kalka-ghost]')
  try {
    await chat.submit('Design a card')
    await expect.poll(() => stream.evaluate((s) => s.ready())).toBe(true)
    await stream.evaluate((s) => s.advance())
    await expect(frame.contentFrame().getByText('First')).toHaveCSS('color', 'rgb(18, 52, 86)')
    await expect(frame).toHaveCSS('left', '80px')
    // The preview stays under the canvas controls while the agent is writing.
    const point = await frame.contentFrame().getByText('First').boundingBox()
    if (!point) throw new Error('No visible preview to zoom over')
    await chat.page.mouse.move(point.x + 10, point.y + 10)
    await chat.page.keyboard.down('Control')
    await chat.page.mouse.wheel(0, -100)
    await chat.page.keyboard.up('Control')
    await expect
      .poll(() => chat.page.evaluate(() => window.kalka?.getStore?.().state.zoom))
      .toBeGreaterThan(1)
    expect(await documentState(chat.page)).toEqual({ children: [], undo: false })
    await stream.evaluate((s) => s.advance())
    await expect(frame.contentFrame().getByText('First draft')).toBeVisible()
    expect(await documentState(chat.page)).toEqual({ children: [], undo: false })
    await stream.evaluate((s) => s.complete())
    await expect(chat.assistantMessage()).toContainText('Rendered.')
    await expect(frame).toHaveCount(0)
    const committed = await documentState(chat.page)
    expect(committed.children).toHaveLength(1)
    expect(committed.undo).toBe(true)
    await expect(
      chat.page.locator('iframe[data-kalka-artboard]').contentFrame().getByText('First draft')
    ).toBeVisible()
    await chat.page.evaluate(() => window.kalka?.getStore?.().undoAction())
    expect(await documentState(chat.page)).toEqual({ children: [], undo: false })
  } finally {
    await stream.evaluate((s) => s.dispose())
    await stream.dispose()
  }
})

test('drops active content and network loads, then discards a failed HTML stream', async ({
  configuredChat: chat
}) => {
  await setupCanvas(chat.page)
  const requests: string[] = []
  await chat.page.route('https://draft.invalid/**', async (route) => {
    requests.push(route.request().url())
    await route.abort()
  })
  const stream = await installRenderStream(chat.page, {
    html: `<style>div{background:url(https://draft.invalid/bg)}</style>
      <iframe src="https://draft.invalid/embed"></iframe><script>document.body.remove()</script>
      <img src="https://draft.invalid/image" onerror="document.body.remove()">
      <div>Unfinished</div>`,
    pauseAfter: ['Unfinished'],
    outcome: 'provider-error'
  })
  const frame = chat.page.locator('iframe[data-kalka-ghost]')
  try {
    await chat.submit('Start another card')
    await expect.poll(() => stream.evaluate((s) => s.ready())).toBe(true)
    await stream.evaluate((s) => s.advance())
    await expect(frame.contentFrame().getByText('Unfinished')).toBeVisible()
    await expect(frame.contentFrame().locator('iframe, script, [onerror], [src]')).toHaveCount(0)
    await stream.evaluate((s) => s.complete())
    await expect(frame).toHaveCount(0)
    expect(requests).toEqual([])
    expect(await documentState(chat.page)).toEqual({ children: [], undo: false })
  } finally {
    await stream.evaluate((s) => s.dispose())
    await stream.dispose()
  }
})
