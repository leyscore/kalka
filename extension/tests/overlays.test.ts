import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, type Browser, type Page } from '@playwright/test'

import type { ClearedOverlays } from '../src/page/overlays'

// What covers a page is read from the boxes the browser lays out, so the fixtures are laid out
// in Chromium: Playwright's own when it is installed, the Chrome on this machine otherwise.

const SOURCE = join(import.meta.dir, '..', 'src', 'page', 'overlays.ts')

/** `clearOverlays` as one classic script that puts it on the page as `window.clearOverlays`. */
async function buildScript(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'kalka-overlays-'))
  try {
    const entry = join(dir, 'entry.ts')
    await writeFile(
      entry,
      `import { clearOverlays } from ${JSON.stringify(SOURCE)}\nObject.assign(window, { clearOverlays })\n`
    )
    const result = await Bun.build({ entrypoints: [entry], target: 'browser', format: 'iife' })
    const output = result.outputs[0]
    if (!result.success || !output) throw new AggregateError(result.logs, 'Did not build.')
    return await output.text()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function launch(): Promise<Browser | null> {
  try {
    return await chromium.launch()
  } catch {
    return chromium.launch({ channel: 'chrome' }).catch(() => null)
  }
}

const browser = await launch()
let script = ''

beforeAll(async () => {
  script = await buildScript()
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

const ARTICLE = `<main><h1>The page</h1>${'<p>What the page is about, at length.</p>'.repeat(40)}</main>`

/** Lays `body` out at 1440 × 900, clears it, and answers what was cleared and what stays. */
async function cleared(body: string, head = ''): Promise<{ result: ClearedOverlays; page: Page }> {
  if (!browser) throw new Error('No browser')
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.setContent(`<!doctype html><html><head>${head}</head><body>${body}</body></html>`)
  await page.addScriptTag({ content: script })
  const result = (await page.evaluate('window.clearOverlays()')) as ClearedOverlays
  return { result, page }
}

async function present(page: Page, selector: string): Promise<boolean> {
  return (await page.locator(selector).count()) > 0
}

describe.skipIf(browser === null)('clearing what covers a page', () => {
  test('takes out a cookie banner pinned to the bottom and keeps the page', async () => {
    const { result, page } = await cleared(
      `${ARTICLE}
        <div id="notice" style="position:fixed;left:0;right:0;bottom:0;padding:24px;background:#fff;z-index:9999">
          We use cookies to improve your experience. <button>Accept all</button>
        </div>`
    )
    expect(await present(page, '#notice')).toBe(false)
    expect(await present(page, 'main h1')).toBe(true)
    expect(result.removed).toBe(1)
    await page.close()
  })

  test('takes out a consent manager by its own elements, wherever they sit', async () => {
    const { page } = await cleared(
      `${ARTICLE}<div id="onetrust-consent-sdk"><div>Manage preferences</div></div>`
    )
    expect(await present(page, '#onetrust-consent-sdk')).toBe(false)
    await page.close()
  })

  test('keeps a sticky or fixed site header, even one that links to the cookie policy', async () => {
    const { result, page } = await cleared(
      `<header id="sticky" style="position:sticky;top:0;height:64px;background:#fff;z-index:50">
          <nav><a href="/">Home</a> <a href="/cookies">Cookie policy</a></nav>
        </header>
        <div id="fixed" style="position:fixed;top:0;left:0;right:0;height:56px;z-index:100">
          <nav><a href="/">Docs</a></nav>
        </div>
        ${ARTICLE}`
    )
    expect(await present(page, '#sticky')).toBe(true)
    expect(await present(page, '#fixed')).toBe(true)
    expect(result.removed).toBe(0)
    await page.close()
  })

  test('takes out a newsletter modal and the backdrop behind it', async () => {
    const { result, page } = await cleared(
      `${ARTICLE}
        <div id="backdrop" style="position:fixed;inset:0;background:#00000080;z-index:1000"></div>
        <div id="modal" role="dialog" aria-modal="true"
          style="position:fixed;top:200px;left:520px;width:400px;height:300px;background:#fff;z-index:1001">
          <h2>Join our newsletter</h2><input placeholder="Email"><button>Subscribe</button>
        </div>`
    )
    expect(await present(page, '#backdrop')).toBe(false)
    expect(await present(page, '#modal')).toBe(false)
    expect(result.removed).toBe(2)
    await page.close()
  })

  test('takes out a chat bubble in a corner', async () => {
    const { page } = await cleared(
      `${ARTICLE}<div id="chat" style="position:fixed;right:24px;bottom:24px;width:56px;height:56px;border-radius:50%;background:#000;z-index:2147483000"></div>`
    )
    expect(await present(page, '#chat')).toBe(false)
    await page.close()
  })

  test('keeps a fixed background drawn behind the page and a fixed shell that holds it', async () => {
    const { result, page } = await cleared(
      `<div id="glow" style="position:fixed;inset:0;z-index:-1;background:radial-gradient(#a0f,#000)"></div>
        <div id="shell" style="position:fixed;inset:0;overflow:auto">${ARTICLE}</div>`
    )
    expect(await present(page, '#glow')).toBe(true)
    expect(await present(page, '#shell')).toBe(true)
    expect(result.removed).toBe(0)
    await page.close()
  })

  test('gives the page back the scrolling a modal locked', async () => {
    const { result, page } = await cleared(
      `${ARTICLE}<div role="dialog" aria-modal="true" style="position:fixed;top:100px;left:100px;width:300px;height:200px;background:#fff">Sign up</div>`,
      '<style>html,body{overflow:hidden}body{position:fixed;top:-300px;width:100%}</style>'
    )
    expect(result.unlocked).toBe(true)
    const styles = await page.evaluate(() => ({
      html: getComputedStyle(document.documentElement).overflowY,
      body: getComputedStyle(document.body).overflowY,
      position: getComputedStyle(document.body).position,
      top: document.body.getBoundingClientRect().top
    }))
    expect(styles.html).not.toBe('hidden')
    expect(styles.body).not.toBe('hidden')
    expect(styles.position).toBe('static')
    expect(styles.top).toBeGreaterThanOrEqual(0)
    await page.close()
  })
})
