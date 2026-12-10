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
  test('ends what ends and holds what loops where it is', async () => {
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
    const state = (await page.evaluate(`(async () => {
      const spin = document.getElementById('spin').getAnimations()[0]
      spin.currentTime = 1500
      const settled = window.settleAnimations()
      await new Promise((resolve) => setTimeout(resolve, 200))
      return {
        settled,
        title: getComputedStyle(document.getElementById('title')).opacity,
        spin: getComputedStyle(document.getElementById('spin')).translate,
        playing: spin.playState
      }
    })()`)) as { settled: number; title: string; spin: string; playing: string }
    expect(state.settled).toBe(2)
    expect(state.title).toBe('1')
    expect(state.spin).toBe('50px')
    expect(state.playing).toBe('paused')
    await page.close()
  })
})
