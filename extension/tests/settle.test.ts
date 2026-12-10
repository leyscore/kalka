import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { fixturePage, launchBrowser, pageScript } from './helpers/browser'

const browser = await launchBrowser()
let script = ''

beforeAll(async () => {
  script = await pageScript(join(import.meta.dir, '..', 'src', 'page', 'settle.ts'), [
    'settleAnimations'
  ])
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

describe.skipIf(browser === null)('bringing a page to rest', () => {
  test('ends what ends and holds what loops at its first frame', async () => {
    if (!browser) return
    const page = await fixturePage(
      browser,
      script,
      `<h1 id="title">Hello</h1><div id="spin">Loading</div>`,
      `<style>
        @keyframes in { from { opacity: 0 } to { opacity: 1 } }
        @keyframes spin { from { translate: 0 } to { translate: 100px } }
        #title { animation: in 60s both }
        #spin { animation: spin 3s linear infinite }
      </style>`
    )
    const state = (await page.evaluate(`(() => {
      const settled = window.settleAnimations()
      return {
        settled,
        title: getComputedStyle(document.getElementById('title')).opacity,
        spin: getComputedStyle(document.getElementById('spin')).translate
      }
    })()`)) as { settled: number; title: string; spin: string }
    expect(state.settled).toBe(2)
    expect(state.title).toBe('1')
    expect(['0px', 'none']).toContain(state.spin)
    await page.close()
  })
})
