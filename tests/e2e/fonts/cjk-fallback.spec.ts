import { expect, test } from '@playwright/test'

import type * as AppFonts from '@/app/editor/fonts'

import { FontDesk } from '#tests/helpers/editor/fonts'
import { textLayer } from '#tests/helpers/editor/text'

test('Chinese text a tool writes asks for Chinese letters, and is drawn again', async ({
  page
}) => {
  const fonts = await FontDesk.open(page)
  // A tool writes in the graph itself, where a picture of the text can already be kept.
  const written = await page.evaluate(async () => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('No open document')
    const { id } = store.graph.createNode('TEXT', store.state.currentPageId, {
      name: 'Greeting',
      text: '你好世界',
      width: 300,
      height: 60,
      textPicture: new Uint8Array([1, 2, 3])
    })
    const path = '/src/app/editor/fonts/index.ts'
    const app: typeof AppFonts = await import(path)
    await app.loadFont('Inter', 'Regular')
    const changed = await app.ensureGraphFonts(store.graph, [id])
    return { changed, picture: store.graph.getNode(id)?.textPicture }
  })

  expect(written).toEqual({ changed: true, picture: null })
  expect(new Set(await fonts.fallbacks.evaluate(({ asked }) => asked))).toEqual(new Set(['cjk-sc']))
  fonts.editor.expectNoCrash()
})

test('Chinese text waits for its letters, and is drawn once more when they come', async ({
  page
}) => {
  const fonts = await FontDesk.open(page, { late: true })
  const redraws = await page.evaluateHandle(
    async (plan) => {
      const store = window.kalka?.getStore?.()
      if (!store?.renderer) throw new Error('Nothing draws the document')
      const { id } = store.graph.createNode('TEXT', store.state.currentPageId, plan)
      const seen = { id, count: 0 }
      await store.renderer.loadFonts(() => {
        seen.count += 1
        store.requestRender()
      })
      return seen
    },
    textLayer('你好世界App', { textLanguage: 'zh-Hans', fontSize: 32 })
  )
  const text = await redraws.evaluate(({ id }) => id)
  const drawn = () => redraws.evaluate(({ count }) => count)
  expect(await fonts.readiness(text)).not.toBe('ready')
  expect(await drawn()).toBe(0)

  await fonts.fallbacks.evaluate((library) => library.deliver())

  await expect.poll(() => fonts.readiness(text)).toBe('ready')
  await fonts.editor.canvas.waitForRender()
  expect(await drawn()).toBe(1)
  fonts.editor.expectNoCrash()
})
