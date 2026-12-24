import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { fromUint8Array } from 'js-base64'

import { fixturePage, launchBrowser, pageScript } from './helpers/browser'

const browser = await launchBrowser()
let script = ''

beforeAll(async () => {
  script = await pageScript(join(import.meta.dir, '..', 'src', 'content', 'overlay.ts'), [
    'Inspector'
  ])
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

const font = async (path: string) =>
  fromUint8Array(
    await Bun.file(Bun.resolveSync(`@fontsource-variable/${path}`, import.meta.dir)).bytes()
  )

/** The inspector open on a page with one title, on a computer set to a light or a dark look. */
async function inspected(colorScheme: 'light' | 'dark') {
  if (!browser) throw new Error('No browser')
  const page = await fixturePage(browser, script, '<main><h1>Title</h1></main>')
  await page.emulateMedia({ colorScheme })
  const fonts = {
    sans: await font('geist/files/geist-latin-wght-normal.woff2'),
    mono: await font('geist-mono/files/geist-mono-latin-wght-normal.woff2')
  }
  await page.evaluate(`(() => {
    window.inspector = new window.Inspector('kalka', () => {})
    window.inspector.start()
    window.inspector.setFonts(${JSON.stringify(fonts)})
  })()`)
  return page
}

describe.skipIf(browser === null)('the inspector', () => {
  test('is light or dark as the computer is', async () => {
    const grounds: string[] = []
    for (const scheme of ['light', 'dark'] as const) {
      const page = await inspected(scheme)
      const panel = page.locator('[data-kalka-snapshot] .panel')
      grounds.push(await panel.evaluate((element) => getComputedStyle(element).backgroundColor))
      await page.close()
    }
    expect(new Set(grounds).size).toBe(2)
  })

  test('leaves neither its typefaces nor itself on the page', async () => {
    const page = await inspected('light')
    const left = () => page.evaluate('document.fonts.size')
    expect(await left()).toBe(2)
    await page.keyboard.press('Escape')
    expect(await left()).toBe(0)
    expect(await page.locator('[data-kalka-snapshot]').count()).toBe(0)
    await page.close()
  })

  test('shows its bar once an element is clicked, and Parent takes what holds it', async () => {
    const page = await inspected('light')
    await page.locator('h1').hover()
    const part = (selector: string) => page.locator(`[data-kalka-snapshot] ${selector}`)
    expect(await part('.bar').isVisible()).toBe(false)
    await page.mouse.down()
    await page.mouse.up()
    expect(await part('.bar').isVisible()).toBe(true)
    await part('.bar').getByText('Parent').click()
    expect(await part('.head b').textContent()).toBe('main')
    await page.close()
  })
})
