import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

async function write(page: Page, html: string) {
  // The icon list isn't what is tested, and a machine without a network can't fetch it.
  await page.route('https://api.iconify.design/**', (route) => route.fulfill({ json: {} }))
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.evaluate(
    (html) => window.kalka?.test?.automation?.('tool', { name: 'write_html', args: { html } }),
    html
  )
  // An artboard at rest keeps the last step of an animation, which other helpers wait to be gone.
  await expect.poll(() => moved(page, 'dom-scene', 'body')).toBe(0)
  await selectPage(page)
  return canvas
}

/** Selects the artboard written as HTML, or the layer in it of this class. */
function selectPage(page: Page, htmlClass?: string) {
  return page.evaluate((htmlClass) => {
    const store = window.kalka?.getStore?.()
    const layer = [...(store?.graph.getAllNodes() ?? [])].find((node) =>
      htmlClass ? node.htmlClasses.includes(htmlClass) : node.written !== null
    )
    if (layer) store?.select([layer.id])
  }, htmlClass)
}

/** How far to the right an element of the page that plays, or of the one at rest, is moved. */
function moved(page: Page, where: 'state-preview' | 'dom-scene', selector: string) {
  return page.evaluate(
    ([where, selector]) => {
      const frame = document.querySelector<HTMLIFrameElement>(`[data-test-id="${where}"] iframe`)
      const element = frame?.contentDocument?.querySelector(selector)
      const style = element && frame?.contentWindow?.getComputedStyle(element)
      return style ? new DOMMatrix(style.transform).e : null
    },
    [where, selector] as const
  )
}

/** The section that holds the states of the page, and plays it. */
const section = (page: Page) => page.getByTestId('page-states-section')
const play = (page: Page) => section(page).getByRole('button', { name: 'Play animations' })
const stop = (page: Page) => section(page).getByRole('button', { name: 'Stop animations' })

const LOOP = `<style>
  @keyframes drift { from { transform: translateX(10px) } to { transform: translateX(400px) } }
  main { padding: 40px; height: 200px }
  .dot { width: 40px; height: 40px; background: red; animation: drift 4s linear infinite }
</style><main><div class="dot"></div><p class="note">Still</p></main>`

test('a page plays its animations on request, and rests for the next edit', async ({ page }) => {
  const canvas = await write(page, LOOP)
  expect(await moved(page, 'dom-scene', '.dot')).toBe(0)
  await play(page).click()
  await expect(page.getByText('Animations playing')).toBeVisible()
  const start = await moved(page, 'state-preview', '.dot')
  await expect.poll(() => moved(page, 'state-preview', '.dot')).not.toBe(start)
  expect(await moved(page, 'dom-scene', '.dot')).toBe(0)

  await selectPage(page, 'note')
  await expect(page.getByTestId('state-preview')).toHaveCount(0)
  await selectPage(page)
  await play(page).click()
  await stop(page).click()
  await expect(page.getByTestId('state-preview')).toHaveCount(0)
  canvas.assertNoErrors()
})

test('a page whose animations end rests by itself', async ({ page }) => {
  const canvas = await write(
    page,
    `<style>
      @keyframes enter { from { transform: translateX(-80px); opacity: 0 } }
      h1 { animation: enter 1s both }
    </style><h1>Bread</h1>`
  )
  await play(page).click()
  await expect(page.getByTestId('state-preview')).toBeVisible()
  await expect(page.getByTestId('state-preview')).toHaveCount(0)
  await expect(play(page)).toBeVisible()
  canvas.assertNoErrors()
})

test('an animation of the Prototype tab plays from the code of its page', async ({ page }) => {
  const canvas = await write(
    page,
    `<h1 style="animation: kalka-marquee 9000ms linear infinite">Bread</h1>`
  )
  await play(page).click()
  const running = () =>
    page.evaluate(() => {
      const frame = document.querySelector<HTMLIFrameElement>(
        '[data-test-id="state-preview"] iframe'
      )
      return frame?.contentDocument?.getAnimations().map(({ playState }) => playState)
    })
  await expect.poll(running).toEqual(['running'])
  canvas.assertNoErrors()
})

test('a drawing that animates itself is still until its page plays', async ({ page }) => {
  const canvas = await write(
    page,
    `<svg width="200" height="60"><rect width="40" height="40" fill="red">
      <animate attributeName="x" from="0" to="160" dur="3s" repeatCount="indefinite"/>
    </rect></svg>`
  )
  const x = (where: string) =>
    page.evaluate((where) => {
      const frame = document.querySelector<HTMLIFrameElement>(`[data-test-id="${where}"] iframe`)
      return frame?.contentDocument?.querySelector('rect')?.x.animVal.value ?? null
    }, where)
  const rest = await x('dom-scene')
  await play(page).click()
  await expect.poll(() => x('state-preview')).toBeGreaterThan(20)
  expect(await x('dom-scene')).toBe(rest)
  canvas.assertNoErrors()
})

test('a page that only answers the pointer has nothing to play', async ({ page }) => {
  await write(
    page,
    `<style>
      @keyframes shake { to { transform: translateX(4px) } }
      a:hover { animation: shake 1s }
    </style><a href="/">Buy</a>`
  )
  // The panel shows the link's hover, so it is there and has only no animation to play.
  await expect(page.getByTestId('page-states-section')).toBeVisible()
  await expect(play(page)).toHaveCount(0)
})
