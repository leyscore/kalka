import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { HTMLSource } from '@kalka/engine'

import { dropOwnStyles, moveStylesToClass } from '#core/tools/html/page-classes'

/** The page after `change` on its element with the class `card`. */
function changed(
  html: string,
  change: (source: HTMLSource, element: number) => boolean
): { done: boolean; code: string } {
  const source = expectDefined(HTMLSource.create(html))
  const card = expectDefined(
    source.elements(0).find(({ attributes }) => attributes?.class === 'card')
  ).id
  return { done: change(source, card), code: source.text }
}

const page = (rules: string, card: string) =>
  `<style>${rules}</style><div class="card" style="${card}">A</div><div class="card">B</div>`

describe('the classes of a page kept as it was written', () => {
  test('take what one of their elements has of its own', () => {
    const { done, code } = changed(
      page('.card { background: #eee; padding: 4px }', 'background: red'),
      moveStylesToClass
    )
    expect(done).toBe(true)
    expect(code).toContain('background: red; padding: 4px')
    expect(code).toContain('<div class="card">A</div>')
  })

  test('leave an element where it is, at its size', () => {
    const { code } = changed(
      page('.card { color: blue }', 'left: 10px; width: 40px; --a: 1; color: red'),
      moveStylesToClass
    )
    expect(code).toContain('.card { color: red }')
    expect(code).toContain('style="left: 10px; width: 40px; --a: 1;"')
  })

  test('are changed in the rule that says the property, not in one for hovering or a width', () => {
    const { code } = changed(
      page(
        '.card { color: blue } .card.big { margin: 0 } .card:hover { color: green } @media (width < 9px) { .card { color: pink } } main .card { color: gray }',
        'color: red'
      ),
      moveStylesToClass
    )
    expect(code).toContain('.card { color: red }')
    expect(code).toContain('.card:hover { color: green }')
    expect(code).toContain('.card { color: pink }')
  })

  test('get a rule when the page has none for them', () => {
    const { done, code } = changed(page('p { margin: 0 }', 'color: red'), moveStylesToClass)
    expect(done).toBe(true)
    expect(code).toMatch(/\.card \{\s*color: red;?\s*\}/)
  })

  test('win again over an element that is reset', () => {
    const { done, code } = changed(
      page('.card { color: blue }', 'top: 2px; color: red; padding: 9px'),
      dropOwnStyles
    )
    expect(done).toBe(true)
    expect(code).toContain('.card { color: blue }')
    expect(code).toContain('style="top: 2px;"')
  })
})
