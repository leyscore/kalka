// Parts of the capture that read what the browser laid out are tested in Chromium: Playwright's
// own when it is installed, the Chrome on this machine otherwise. Without either, those tests skip.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, type Browser, type Page } from '@playwright/test'

export async function launchBrowser(): Promise<Browser | null> {
  try {
    return await chromium.launch()
  } catch {
    return chromium.launch({ channel: 'chrome' }).catch(() => null)
  }
}

/**
 * Exports of a source module as one classic script that puts them on the page's `window`, for
 * `page.addScriptTag`.
 */
export async function pageScript(source: string, names: readonly string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'kalka-extension-test-'))
  try {
    const entry = join(dir, 'entry.ts')
    const list = names.join(', ')
    await writeFile(
      entry,
      `import { ${list} } from ${JSON.stringify(source)}\nObject.assign(window, { ${list} })\n`
    )
    const result = await Bun.build({ entrypoints: [entry], target: 'browser', format: 'iife' })
    const output = result.outputs[0]
    if (!result.success || !output) throw new AggregateError(result.logs, 'Did not build.')
    return await output.text()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** A page laid out at 1440 × 900 with `body`, `head` and `script` on it. */
export async function fixturePage(
  browser: Browser,
  script: string,
  body: string,
  head = ''
): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.setContent(`<!doctype html><html><head>${head}</head><body>${body}</body></html>`)
  await page.addScriptTag({ content: script })
  return page
}
