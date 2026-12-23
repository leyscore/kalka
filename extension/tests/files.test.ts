import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { launchBrowser, pageScript } from './helpers/browser'

const browser = await launchBrowser()
let script = ''

beforeAll(async () => {
  script = await pageScript(join(import.meta.dir, '..', 'src', 'content', 'files.ts'), [
    'withFiles'
  ])
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

const FONT = Bun.file(
  Bun.resolveSync('@fontsource-variable/geist/files/geist-latin-wght-normal.woff2', import.meta.dir)
)

const face = (weight: number, range = 'U+0000-00FF') =>
  `@font-face { font-family: 'Far'; font-weight: ${weight}; src: url("https://fonts.test/${weight}.woff2") format('woff2'); unicode-range: ${range}; }`

const SPRITE = `<svg xmlns="http://www.w3.org/2000/svg">
  <linearGradient id="paint"><stop stop-color="red"/></linearGradient>
  <symbol id="logo" viewBox="0 0 10 10" onclick="alert(1)"><script>alert(1)</script><circle r="5" fill="url(#paint)"/></symbol>
  <symbol id="other"><path d="M0 0"/></symbol></svg>`

/** What `withFiles` makes of `html` on a page of site.test, which draws `body`. */
async function filled(html: string, body = ''): Promise<string> {
  if (!browser) throw new Error('No browser')
  const page = await browser.newPage()
  const font = Buffer.from(await FONT.bytes())
  await page.route('**/*', (route) => {
    const { hostname, pathname } = new URL(route.request().url())
    if (pathname === '/icons.svg')
      return route.fulfill({ contentType: 'image/svg+xml', body: SPRITE })
    if (pathname === '/faces.css')
      return route.fulfill({
        contentType: 'text/css',
        body: `${face(400)}\n${face(700)}\n${face(400, 'U+0400-04FF').replace('400.w', 'far.w')}`
      })
    if (hostname === 'fonts.test')
      return route.fulfill({
        contentType: 'font/woff2',
        headers: { 'access-control-allow-origin': '*' },
        body: font
      })
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><link rel="stylesheet" href="https://fonts.test/faces.css">${body}`
    })
  })
  await page.goto('https://site.test/')
  await page.evaluate('document.fonts.ready')
  await page.addScriptTag({ content: script })
  const result: unknown = await page.evaluate(`window.withFiles(${JSON.stringify(html)})`)
  await page.close()
  if (typeof result !== 'string') throw new Error('No copy')
  return result
}

describe.skipIf(browser === null)('the files a copy carries', () => {
  test("brings the fonts drawn from another site's style sheet, and no other", async () => {
    const rules = [face(400), face(700), face(400, 'U+0400-04FF').replace('400.w', 'far.w')]
    const html = await filled(
      `<style>${rules.join('\n')}</style><p>Hello</p>`,
      `<p style="font-family: Far">Hello</p>`
    )
    expect(html).not.toContain('https://fonts.test/400.woff2')
    expect(html).toContain('data:font/woff2;base64,')
    expect(html).toContain('https://fonts.test/700.woff2')
    expect(html).toContain('https://fonts.test/far.woff2')
  })

  test('brings an icon drawn from a sprite file, with what it refers to there', async () => {
    const html = await filled('<svg class="icon"><use href="/icons.svg#logo"></use></svg>')
    expect(html).toContain('<use href="#kalka-sprite-logo"></use>')
    expect(html).toContain('<symbol id="kalka-sprite-logo"')
    expect(html).toContain('id="kalka-sprite-paint"')
    expect(html).toContain('url(#kalka-sprite-paint)')
    expect(html).not.toContain('other')
    expect(html).not.toContain('alert')
  })

  test('leaves the link to an icon it cannot read', async () => {
    const svg = '<svg><use href="/icons.svg#missing"></use></svg>'
    expect(await filled(svg)).toBe(svg)
  })
})
