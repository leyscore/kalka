import { expect, test } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { dropCode } from '#tests/helpers/written-html'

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
  const write = async (args: Record<string, string>) => {
    await page.evaluate(
      (input) => window.kalka?.test?.automation?.('tool', { name: 'write_html', args: input }),
      args
    )
    await dropCode(page)
  }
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

const NIGHT_FRAME = `<style>
  .chevron { width: 8px; height: 8px; border-top: 1px solid currentColor; border-right: 1px solid currentColor }
  .dash { width: 12px; height: 3px; background: currentColor }
</style>
<main data-kalka-name="Night" style="position: relative; width: 400px; height: 200px; color: #fff; font-family: Georgia; background: #111144">
  <div data-kalka-name="Sky" style="position: absolute; inset: 0"></div>
  <div data-kalka-name="Bar" style="width: 300px; height: 60px"></div>
</main>`

const NIGHT_SECTION = `<div data-kalka-name="Bar" style="width: 300px; height: 60px; display: flex; gap: 8px">
  <p style="margin: 0">Inherited</p>
  <div style="color: #b4a6ff"><div class="dash" data-kalka-name="Dash"></div></div>
  <div class="chevron" data-kalka-name="Chevron" style="border-width: 2px"></div>
  <div data-kalka-name="Pill" style="width: 90px; height: 40px; font-size: 13px; line-height: 40px; text-align: center; background: #d9d4ff">Today</div>
</div>`

test('a section written into a frame takes its color, font and box as if nested in its HTML', async ({
  page
}) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const write = async (args: Record<string, string>) => {
    await page.evaluate(
      (input) => window.kalka?.test?.automation?.('tool', { name: 'write_html', args: input }),
      args
    )
    await dropCode(page)
  }
  await write({ html: NIGHT_FRAME })
  await write({
    html: '<div data-kalka-name="Glow" style="position: absolute; inset: 0; background: #f00"></div>',
    replace_id: 'Sky'
  })
  await write({ html: NIGHT_SECTION, replace_id: 'Bar' })
  await canvas.waitForRender()

  const drawn = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const styles: Record<string, Record<string, string | number>> = {}
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe[data-kalka-artboard]'))
      for (const node of store.graph.nodes.values()) {
        const element = frame.contentDocument?.querySelector(`[data-kalka-id="${node.id}"]`)
        if (!element) continue
        const style = getComputedStyle(element)
        const range = element.ownerDocument.createRange()
        range.selectNodeContents(element)
        const words = range.getBoundingClientRect()
        styles[node.name] = {
          background: style.backgroundColor,
          borders: style.borderWidth,
          color: style.color,
          font: style.fontFamily,
          size: `${node.width}x${node.height}`,
          middleX: words.x + words.width / 2,
          middleY: words.y + words.height / 2
        }
        if (node.name === 'Pill') {
          const box = element.getBoundingClientRect()
          styles.PillBox = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
        }
      }
    return styles
  })
  expect(drawn.Inherited).toMatchObject({ color: 'rgb(255, 255, 255)', font: 'Georgia' })
  expect(drawn.Glow?.size).toBe('400x200')
  expect(drawn.Dash?.background).toBe('rgb(180, 166, 255)')
  expect(drawn.Chevron?.borders).toBe('2px 2px 0px 0px')
  expect(Math.abs(Number(drawn.Today?.middleX) - Number(drawn.PillBox?.x))).toBeLessThan(1.5)
  expect(Math.abs(Number(drawn.Today?.middleY) - Number(drawn.PillBox?.y))).toBeLessThan(1.5)
})
