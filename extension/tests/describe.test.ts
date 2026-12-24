import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { fixturePage, launchBrowser, pageScript } from './helpers/browser'

const browser = await launchBrowser()
let script = ''

beforeAll(async () => {
  script = await pageScript(join(import.meta.dir, '..', 'src', 'content', 'describe.ts'), [
    'parentBox'
  ])
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

describe.skipIf(browser === null)('parentBox', () => {
  test('goes up to the body, past elements without a box', async () => {
    if (!browser) throw new Error('No browser')
    const page = await fixturePage(
      browser,
      script,
      '<main><div style="display:contents"><p>One</p></div></main>'
    )
    const path = await page.evaluate<string[]>(`(() => {
      const path = []
      let at = document.querySelector('p')
      while ((at = window.parentBox(at))) path.push(at.localName)
      return path
    })()`)
    expect(path).toEqual(['main', 'body'])
    await page.close()
  })
})
