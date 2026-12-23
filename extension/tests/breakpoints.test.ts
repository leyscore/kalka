import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { fixturePage, launchBrowser, pageScript } from './helpers/browser'

const browser = await launchBrowser()
let script = ''

beforeAll(async () => {
  script = await pageScript(join(import.meta.dir, '..', 'src', 'content', 'breakpoints.ts'), [
    'captureAtWidths'
  ])
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

/** The page's `#root` copied at its own width, on a tablet and on a phone. */
async function copyAtWidths(body: string, css: string) {
  if (!browser) throw new Error('No browser')
  const page = await fixturePage(browser, script, body, `<style>${css}</style>`)
  await page.exposeFunction('emulate', (width: number | null) =>
    page.setViewportSize({ width: width ?? 1440, height: 900 })
  )
  const result = await page.evaluate<{ widths: number[]; copies: string[] }>(`(async () => {
    const root = document.getElementById('root')
    const { capture, widths } = await window.captureAtWidths(root, ['tablet', 'phone'], window.emulate)
    const [own, ...narrow] = capture.html.split(/<template data-kalka-breakpoint="[^>]*>/)
    return { widths, copies: [own, ...narrow.map((copy) => copy.replace('</template>', ''))] }
  })()`)
  await page.close()
  return result
}

describe.skipIf(browser === null)('copying at several widths', () => {
  test("takes the site's own CSS at each width", async () => {
    const { widths, copies } = await copyAtWidths(
      '<section id="root"><a class="menu">Menu</a><p>One</p></section>',
      `.menu{display:none}p{padding:20px}p:hover{color:red}
      @media (max-width:500px){.menu{display:block}p{padding:4px}}`
    )
    expect(widths).toEqual([810, 390])
    expect(copies.map((copy) => /data-kalka-width="(\d+)"/.exec(copy)?.[1])).toEqual([
      '1424',
      '794',
      '374'
    ])
    for (const copy of copies) {
      expect(copy).toContain('p:hover { color:red }')
      expect(copy).toContain('@media (max-width:500px)')
      expect(copy).toContain('<a class="menu">Menu</a>')
    }
  })

  test('takes computed styles at every width when the page moves an element at one', async () => {
    const { copies } = await copyAtWidths(
      `<section id="root"><nav></nav><p>One</p></section><script>
        addEventListener('resize', () => {
          const text = document.querySelector('p')
          if (innerWidth < 500) document.querySelector('nav').append(text)
          else document.getElementById('root').append(text)
        })
      </script>`,
      'p:hover{color:red}'
    )
    expect(copies).toHaveLength(3)
    for (const copy of copies) expect(copy).not.toContain('p:hover')
  })
})
