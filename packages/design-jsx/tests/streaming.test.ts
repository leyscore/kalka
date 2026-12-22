import { describe, expect, test } from 'bun:test'

import {
  buildComponent,
  createElement,
  createStreamingJSXParser,
  resolveToTree,
  type JSXPreviewNode
} from '#design-jsx/index'

type Shape = [type: string, props: Record<string, unknown>, ...children: (Shape | string)[]]

/** Reads JSX that comes in these pieces. */
function read(...pieces: string[]) {
  const parser = createStreamingJSXParser()
  for (const piece of pieces.slice(0, -1)) parser.append(piece)
  return parser.append(pieces.at(-1) ?? '')
}

/** What a preview draws, whatever part of the source each layer comes from. */
const shapeOf = ({ type, props, children }: JSXPreviewNode): Shape => [
  type,
  props,
  ...children.map((child) => (typeof child === 'string' ? child : shapeOf(child)))
]

/** What the code draws so far. */
function drawn(code: string): Shape | null {
  const { tree } = read(code)
  return tree && shapeOf(tree)
}

const isUnsupported = ({ reason }: { reason: string }) => reason === 'unsupported'

describe('code that is still being written', () => {
  test('shows the layers that are open, and the words as they come', () => {
    const parser = createStreamingJSXParser()
    const { tree: early } = parser.append('<Frame w={320} bg="#fafafa"><Text size={18}>Good')
    const { tree: late, pending } = parser.append(' morning</Text></Frame>')
    if (!early || !late) throw new Error('Nothing is shown')
    const card = (words: string) => [
      'frame',
      { w: 320, bg: '#fafafa' },
      ['text', { size: 18 }, words]
    ]

    // What was shown first is not changed by what follows.
    expect(shapeOf(early)).toEqual(card('Good') as Shape)
    expect(shapeOf(late)).toEqual(card('Good morning') as Shape)
    expect(late.sourceStart).toBe(early.sourceStart)
    expect(pending).toBeEmpty()
  })

  test.each(['<', '<Rect', '<Rect h={', '<Rect bg="blu', '<Rect h={12}', '<Rect /'])(
    'does not show a layer whose tag is not closed: %s',
    (code) => {
      expect(read(code).tree).toBeNull()
    }
  )

  test('shows the layers before a tag that is not closed, and says so', () => {
    const { tree, pending } = read('<Frame><Text>Before</Text><Rect h={12}')
    expect(tree && shapeOf(tree)).toEqual(['frame', {}, ['text', {}, 'Before']])
    expect(pending).not.toBeEmpty()
  })

  test('waits for the end of a character that comes in two', () => {
    expect(drawn('<Text>Salt &am')).toEqual(['text', {}, 'Salt '])
    expect(drawn('<Text>Salt \uD83E')).toEqual(['text', {}, 'Salt '])
  })
})

describe('code that would have to run', () => {
  test('is left out, with the layers in it', () => {
    const { tree, pending } = read(
      '<Frame>{rows.map((row) => <Text>{row.title}</Text>)}<Text>Total</Text></Frame>'
    )
    expect(tree && shapeOf(tree)).toEqual(['frame', {}, ['text', {}, 'Total']])
    expect(pending.some(isUnsupported)).toBeTrue()
  })

  test.each([
    'window',
    'Date.now()',
    'new Map()',
    '(() => { throw new Error("it ran") })()',
    '({ get height() { throw 1 } })',
    '{["height"]: 2}',
    '{...size}',
    '[...sizes]',
    '/a+/',
    '3n',
    '1e999'
  ])('is not a value: %s', (value) => {
    const { tree, pending } = read(`<Rect h={${value}} />`)
    expect(tree && shapeOf(tree)).toEqual(['rectangle', {}])
    expect(pending.filter(isUnsupported)).toHaveLength(1)
  })

  test('hides a layer that takes attributes from it', () => {
    expect(read('<Rect {...size} />').tree).toBeNull()
  })

  test('is said to be left out where words are expected', () => {
    expect(read('<Text>{["no", "words"]}</Text>').pending).toHaveLength(1)
  })
})

describe('code that is complete', () => {
  const examples = {
    'layers in a layer':
      '<Frame w={320} bg="#fafafa"><Text size={18}>Hi</Text><Rect h={-4} locked /></Frame>',
    entities: '<Text>Salt &amp; pepper &#x1F336;</Text>',
    'values among words': String.raw`<Text>{"two\nlines"}{7}{true}{undefined}{null}</Text>`,
    'lists and objects': '<Rect strokeDash={[3, 1]} bind={{height: "id", more: {y: -5}}} />',
    'words on lines of their own': '<Frame><Text>\n    two\n    lines\n  </Text></Frame>',
    'quotes in a name': '<Rect name="the &quot;big&quot; one" />',
    'several layers': '<><Rect h={1} /><Rect h={2} /></>',
    'several layers in a layer': '<Frame><><Rect h={1} /><Rect h={2} /></></Frame>',
    'an SVG': '<svg viewBox="0 0 16 16"><path d="M1 1L15 15" /></svg>'
  }

  test.each(Object.entries(examples))('shows what it renders: %s', (_, code) => {
    const { tree } = read(code)
    const rendered = resolveToTree(createElement(buildComponent(code), null))
    expect(tree && shapeOf(tree)).toEqual(rendered && shapeOf(rendered as JSXPreviewNode))
  })

  test.each(Object.entries(examples))('may be cut anywhere: %s', (_, code) => {
    const whole = read(code)
    for (let cut = 0; cut <= code.length; cut++)
      expect(read(code.slice(0, cut), code.slice(cut))).toEqual(whole)
  })

  test('may come one unit at a time, even through an emoji', () => {
    const code = '<Text>Salt &amp; pepper 🌶</Text>'
    expect(read(...code.split(''))).toEqual(read(code))
  })
})

test('layers that were read stay as they are while more code comes', () => {
  const items = 60
  const start = `<Frame>${'<Text>One more</Text>'.repeat(items)}`
  const end = '<Text>The last</Text></Frame>'
  const parser = createStreamingJSXParser()
  const before = parser.append(start).tree?.children ?? []
  let after = parser.append('')
  for (const unit of end) after = parser.append(unit)

  expect(after).toEqual(read(start + end))
  expect(before).toHaveLength(items)
  expect(after.tree?.children.slice(0, items)).toEqual(before)
})

test('an attribute named like a prototype is an attribute', () => {
  const props = read('<Rect __proto__={{hidden: 1}} />').tree?.props ?? {}
  expect(Object.keys(props)).toEqual(['__proto__'])
  expect(Object.getPrototypeOf(props)).toBe(Object.prototype)
})

test('a parser that is reset forgets the code it read', () => {
  const parser = createStreamingJSXParser()
  parser.append('<Frame><Text>Before')
  parser.reset()
  expect(parser.append('<Text>After</Text>')).toEqual(read('<Text>After</Text>'))
})

describe('there is a limit to', () => {
  test('the length of the code, after which a parser still reads', () => {
    const parser = createStreamingJSXParser()
    expect(() => parser.append(' '.repeat(128_001))).toThrow(RangeError)
    expect(parser.append('<Rect />').tree?.type).toBe('rectangle')
  })

  test.each([
    ['how deep layers go', '<Frame>'.repeat(102)],
    ['how many there are', `<Frame>${'<Rect/>'.repeat(10_000)}</Frame>`]
  ])('%s', (_, code) => {
    expect(() => read(code)).toThrow(RangeError)
  })
})
