import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { contentText, counterList, formatCounter } from '../src/content/counters'
import { fixturePage, launchBrowser, pageScript } from './helpers/browser'

describe('the text a pseudo-element draws', () => {
  test('joins its strings, counters and attributes', () => {
    const counters = (name: string) => (name === 'step' ? [2, 3] : [])
    expect(contentText('"Step " counter(step) "."', null, counters)).toBe('Step 3.')
    expect(contentText('counters(step, ".")', null, counters)).toBe('2.3')
    expect(contentText('counter(step, upper-roman)', null, counters)).toBe('III')
  })

  test('draws nothing for a counter the page does not count', () => {
    expect(contentText('counter(line)')).toBe('')
    expect(contentText('none')).toBeNull()
  })

  test('reads a counter list with the default value for names without one', () => {
    expect(counterList('line 0 step', 1)).toEqual([
      ['line', 0],
      ['step', 1]
    ])
    expect(counterList('none', 0)).toEqual([])
  })

  test('writes counter styles', () => {
    expect(formatCounter(4, 'lower-alpha')).toBe('d')
    expect(formatCounter(27, 'upper-latin')).toBe('AA')
    expect(formatCounter(7, 'decimal-leading-zero')).toBe('07')
    expect(formatCounter(1, 'disc')).toBe('•')
  })
})

const browser = await launchBrowser()
let script = ''

beforeAll(async () => {
  script = await pageScript(join(import.meta.dir, '..', 'src', 'content', 'counters.ts'), [
    'countDocument',
    'contentText'
  ])
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

/** The text each `.line`'s `::before` draws, as the capture reads it. */
const LINE_NUMBERS = `(() => {
  const count = window.countDocument(document.documentElement)
  return Array.from(document.querySelectorAll('.line'), (line) =>
    window.contentText(getComputedStyle(line, '::before').content, line, count(line, '::before'))
  )
})()`

describe.skipIf(browser === null)('counting the page', () => {
  test('numbers the lines of each code block as the page draws them', async () => {
    if (!browser) return
    const page = await fixturePage(
      browser,
      script,
      `<pre><code><span class="line">a</span><span class="line">b</span><span class="line">c</span></code></pre>
      <pre><code><span class="line">d</span><span class="line">e</span></code></pre>`,
      `<style>code{counter-reset:line}.line{display:block}
      .line::before{counter-increment:line;content:counter(line)}</style>`
    )
    expect((await page.evaluate(LINE_NUMBERS)) as string[]).toEqual(['1', '2', '3', '1', '2'])
    await page.close()
  })

  test('counts nested lists with counters()', async () => {
    if (!browser) return
    const page = await fixturePage(
      browser,
      script,
      `<ol><li class="line">a<ol><li class="line">b</li><li class="line">c</li></ol></li><li class="line">d</li></ol>`,
      `<style>ol{counter-reset:item;list-style:none}li{counter-increment:item}
      .line::before{content:counters(item, ".") " "}</style>`
    )
    expect((await page.evaluate(LINE_NUMBERS)) as string[]).toEqual(['1 ', '1.1 ', '1.2 ', '2 '])
    await page.close()
  })
})
