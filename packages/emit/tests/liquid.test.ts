import { describe, expect, test } from 'bun:test'

import { liquid } from '#emit/index'
import { Liquid } from 'liquidjs'

const engine = new Liquid()
const printed = (template: liquid.LiquidNode[], keepsSpaces = false) =>
  liquid.printFile({ template, keepsSpaces })
const drawn = (template: liquid.LiquidNode[], values = {}) =>
  engine.parseAndRenderSync(printed(template), values).trim()

describe('a Liquid file', () => {
  test.each(['{{ secret }}', '{% if a %}', '{{{', 'a {', '{% endraw %}'])(
    'reads %p as words, never as code',
    (words) => {
      const entities = drawn([liquid.element('p', [], [liquid.text(words)])])
      expect(entities.replaceAll('&#123;', '{')).toBe(`<p>${words}</p>`)
      const script = liquid.element('script', [], [{ type: 'raw', value: [liquid.text(words)] }])
      expect(drawn([script])).toBe(`<script>${words}</script>`)
      const capture: liquid.LiquidNode = {
        type: 'capture',
        name: 'words',
        words: [liquid.text(words)]
      }
      expect(drawn([capture, liquid.output(liquid.variable('words'))])).toBe(words)
    }
  )

  test('says which words a tag cannot quote, having no way to escape them', () => {
    expect(["It's", 'The "best"', `It's "it"`, 'a }} b'].map(liquid.isQuotable)).toEqual([
      true,
      true,
      false,
      false
    ])
    const assign = (words: string): liquid.LiquidNode => ({
      type: 'assign',
      name: 'title',
      expression: { value: { words } }
    })
    expect(printed([assign("It's")])).toBe('{% assign title = "It\'s" %}\n')
    expect(() => printed([assign(`It's "it"`)])).toThrow('cannot quote')
  })

  test('has attributes that are there for some values only', () => {
    const here: liquid.LiquidAttribute = {
      branches: [
        {
          test: { variable: 'page', is: ['home', 'about'] },
          content: [liquid.attribute('class', 'here')]
        },
        { test: { variable: 'title', given: true }, content: [liquid.attribute('hidden', null)] }
      ]
    }
    const link = [liquid.element('a', [here])]
    expect(drawn(link, { page: 'about' })).toBe('<a class="here"></a>')
    expect(drawn(link, { page: 'plans', title: '' })).toBe('<a hidden></a>')
    expect(drawn(link)).toBe('<a></a>')
  })

  test('puts a snippet on lines of its own only where a space is already', () => {
    const card: liquid.LiquidNode = {
      type: 'render',
      snippet: 'card',
      arguments: { title: liquid.variable('title') },
      before: [{ type: 'assign', name: 'title', expression: { value: { words: 'One' } } }]
    }
    const line = liquid.text('\n')
    const tags = ["{% assign title = 'One' %}", "{% render 'card', title: title %}"]
    expect(printed([liquid.element('div', [], [line, card, line])])).toBe(
      `<div>\n  ${tags.join('\n  ')}\n</div>\n`
    )
    expect(printed([liquid.element('div', [], [card])])).toBe(`<div>${tags.join('')}</div>\n`)
  })
})
