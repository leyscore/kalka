import { describe, expect, test } from 'bun:test'

import { astro, es } from '#emit/index'
import { transform } from '@astrojs/compiler-rs'

const NO_SCRIPT = es.parseModule('')

const printed = (template: astro.AstroNode[], keepsSpaces = false) =>
  astro.printComponent({ script: NO_SCRIPT, template, keepsSpaces })

/** What Astro's own compiler has to say against a file. */
const mistakes = (code: string) => transform(code, { filename: 'Test.astro' }).diagnostics

describe('an Astro component', () => {
  test('has its script between fences and the props it takes', () => {
    const code = astro.printComponent({
      script: es.parseModule('const { label } = Astro.props'),
      template: [astro.element('b', [], [astro.expression(es.identifier('label'))])]
    })
    expect(code).toBe('---\nconst { label } = Astro.props;\n---\n<b>{label}</b>\n')
    expect(mistakes(code)).toEqual([])
  })

  test.each(['{secret}', 'if (a) { b }', '<i>no</i>', 'R&amp;D', 'a > b'])(
    'reads %p as words, never as code',
    (words) => {
      const code = printed([astro.element('p', [], [astro.text(words)])])
      expect(code).not.toMatch(/[{}]|<i>/)
      expect(mistakes(code)).toEqual([])
    }
  )

  test('closes what holds something, and leaves alone what cannot', () => {
    const image = astro.element('img', [{ name: 'alt', value: '' }])
    expect(printed([astro.element('div'), image, astro.element('slot')])).toBe(
      '<div></div><img alt=""><slot />\n'
    )
  })

  test('gives a component the words of a prop as they are', () => {
    const card = (value: string) => printed([astro.element('Card', [{ name: 'title', value }])])
    expect(card('Salt & {pepper}')).toBe('<Card title="Salt & {pepper}" />\n')
    const quoted = card('The "best"\nof it')
    expect(quoted).toContain('title={')
    expect(mistakes(quoted)).toEqual([])
  })

  test('indents lines between elements, not those that show', () => {
    const line = astro.text('\n')
    const item = (inner: astro.AstroNode[]) => astro.element('div', [], inner)
    const nested = () => item([line, item([line, astro.element('br'), line]), line])
    expect(printed([nested()])).toBe('<div>\n  <div>\n    <br>\n  </div>\n</div>\n')
    expect(printed([nested()], true)).toBe('<div>\n<div>\n<br>\n</div>\n</div>\n')
    expect(printed([astro.element('pre', [], [line, astro.element('b'), line])])).toBe(
      '<pre>\n<b></b>\n</pre>\n'
    )
  })
})
