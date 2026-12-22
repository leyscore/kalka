import { describe, expect, test } from 'bun:test'

import { es, jsx } from '#emit/index'

/** An element printed on one line. */
const inline = (tag: string, attributes: es.SyntaxNode[], ...children: es.SyntaxNode[]) =>
  jsx.printJSX(jsx.element(tag, attributes, children, 'inline'))

const named = (value: string) => jsx.attribute('label', jsx.stringValue(value))

describe('what a design says, written as JSX', () => {
  test('is as it was typed when JSX reads it back the same', () => {
    expect(inline('Tab', [named('Open it')], jsx.text('Now'))).toBe(
      '<Tab label="Open it">Now</Tab>'
    )
  })

  test.each([
    ['a quote', '" onClick={steal} "'],
    ['an entity', 'Salt &amp; pepper'],
    ['a backslash', String.raw`C:\new`],
    ['a line break', 'First\nsecond']
  ])('is a string in braces as an attribute with %s', (_, value) => {
    expect(inline('Tab', [named(value)])).toBe(`<Tab label={${JSON.stringify(value)}} />`)
  })

  test.each([
    ['braces', '{name}'],
    ['a tag', '<script>'],
    ['an ampersand', 'you & me'],
    ['a line break', 'First\nsecond'],
    ['spaces around it', ' wide '],
    ['nothing in it', '']
  ])('is a string in braces as text with %s', (_, value) => {
    expect(inline('Tab', [], jsx.text(value))).toBe(`<Tab>{${JSON.stringify(value)}}</Tab>`)
  })
})

describe('elements', () => {
  test('have an attribute without a value for one that is only there', () => {
    expect(inline('Tab', [jsx.attribute('active', null)])).toBe('<Tab active />')
  })

  test('have a line per child, indented from their own depth', () => {
    const tab = (depth: number) => jsx.element('Tabs.Tab', [], [], depth)
    const list = jsx.element('Tabs.List', [jsx.spread(es.identifier('rest'))], [tab(1), tab(1)], 0)
    expect(jsx.printJSX(list).split('\n')).toEqual([
      '<Tabs.List {...rest}>',
      '  <Tabs.Tab />',
      '  <Tabs.Tab />',
      '</Tabs.List>'
    ])
  })
})

describe('a module with JSX in it', () => {
  test('has the holes of its template filled, also in the types of what fills them', () => {
    const template = es.parseModule(
      "import { Tab } from './tab'\nexport const One = ($props: $Type): Node => $markup"
    )
    const module = es.fill(template, {
      $props: es.identifier('options'),
      $Type: es.identifier('TabOptions'),
      $markup: jsx.element('Tab', [jsx.spread(es.identifier('options'))], [], 0)
    })
    expect(jsx.printModule(module)).toBe(
      'import { Tab } from "./tab";\n\n' +
        'export const One = (options: TabOptions): Node => <Tab {...options} />;'
    )
  })

  test('is TypeScript around markup that goes over several lines', () => {
    const icon = jsx.element('Icon', [named('Close')], [], 2)
    const body = jsx.element('button', [], [icon], 1)
    const module = es.fill(es.parseModule('function Close() { return $body }'), { $body: body })
    expect(jsx.printModule(module).split('\n')).toEqual([
      'function Close() {',
      '  return <button>',
      '    <Icon label="Close" />',
      '  </button>;',
      '}'
    ])
  })
})

test('numbers print with their sign and their fraction, and only real ones do', () => {
  const printed = (value: number) => es.printExpression(es.number(value))
  expect([0, 12, 2.5, -10].map(printed)).toEqual(['0', '12', '2.5', '-10'])
  expect(() => printed(Number.NaN)).toThrow()
  expect(() => printed(Number.POSITIVE_INFINITY)).toThrow()
})
