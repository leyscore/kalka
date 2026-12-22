import { describe, expect, test } from 'bun:test'

import { pseudoText } from '#dom-css/runtime/measure/pseudo'
import { selectorsOf, specificityOf } from '#dom-css/runtime/measure/rules'

describe('style rules of a measured page', () => {
  test('orders selectors by ids, then classes, then element names', () => {
    const ordered = [
      '*',
      'h3',
      '.card h3',
      '.btn.ghost',
      '.btn.ghost::before',
      '#nav a',
      '#nav a.on:hover'
    ]
    const specificities = ordered.map(specificityOf)
    expect(specificities).toEqual([...specificities].sort((a, b) => a - b))
    expect(new Set(specificities).size).toBe(ordered.length)
  })

  test('counts what is inside :is and :not, nothing for :where, and escaped names once', () => {
    expect(specificityOf('.a:not(.b, #c)')).toBe(specificityOf('.a#c'))
    expect(specificityOf(':where(.a, #b) p')).toBe(specificityOf('p'))
    expect(specificityOf('.w-1\\/2')).toBe(specificityOf('.w'))
    expect(specificityOf('li:nth-child(2n+1)')).toBe(specificityOf('li.odd'))
  })

  test('splits a selector list outside parentheses', () => {
    expect(selectorsOf('a:is(.b, .c), d[title="x"]')).toEqual(['a:is(.b, .c)', 'd[title="x"]'])
  })
})

test('reads the text of a pseudo-element, and leaves counters and pictures to the page', () => {
  const element = { getAttribute: (name: string) => (name === 'data-step' ? '3' : null) }
  const read = (content: string) => pseudoText(content, element)
  expect(read('"✓"')).toBe('✓')
  expect(read('""')).toBe('')
  expect(read('"Step " attr(data-step)')).toBe('Step 3')
  expect(read('"say \\"hi\\""')).toBe('say "hi"')
  for (const other of ['none', 'normal', 'counter(line)', 'url("a.png")'])
    expect(read(other)).toBeNull()
})
