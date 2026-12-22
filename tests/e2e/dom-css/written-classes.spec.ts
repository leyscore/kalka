import { expect, test } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

const FRAME = `<style>
  .portrait { width: 26px; height: 26px; border-radius: 50%; background: #9a86ce }
  .chevron { width: 9px; height: 9px; border-top: 2px solid #d5d7ee; border-right: 2px solid #d5d7ee }
  .control { display: flex; border-radius: 24px }
</style>
<main data-kalka-name="Player" style="width: 400px; height: 200px"><div data-kalka-name="Bar"></div></main>`

const SECTION = `<div data-kalka-name="Bar" style="display: flex; gap: 8px">
  <div class="portrait" data-kalka-name="Portrait"></div>
  <div class="chevron" data-kalka-name="Chevron"></div>
  <button class="control" data-kalka-name="Pause" style="width: 68px; height: 68px; border-radius: 34px"></button>
</div>`

test('a section written after its classes keeps circles, one-sided borders and inline corners', async ({
  page
}) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const write = (args: Record<string, string>) =>
    page.evaluate(
      (input) => window.kalka?.test?.automation?.('tool', { name: 'write_html', args: input }),
      args
    )
  await write({ html: FRAME })
  await write({ html: SECTION, replace_id: 'Bar' })
  await canvas.waitForRender()

  const drawn = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const styles: Record<string, { radius: number; borders: string }> = {}
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe[data-kalka-artboard]'))
      for (const node of store.graph.nodes.values()) {
        const element = frame.contentDocument?.querySelector(`[data-kalka-id="${node.id}"]`)
        if (!element) continue
        const style = getComputedStyle(element)
        styles[node.name] = {
          radius: Number.parseFloat(style.borderTopLeftRadius),
          borders: style.borderWidth
        }
      }
    return styles
  })
  expect(drawn.Portrait?.radius).toBeGreaterThanOrEqual(13)
  expect(drawn.Pause?.radius).toBe(34)
  expect(drawn.Chevron?.borders).toBe('2px 2px 0px 0px')
})
