import { describe, expect, test } from 'bun:test'

import { HTMLSource, setEngineEnabled } from '../src'

const PAGE = `\uFEFF<style>
  .card { color: var(--ink) } /* été */
  .card:hover { opacity: .8 }
</style>
<div class="card" data-track='go'>Café <b>noir</b></div>
`

function read(html: string): HTMLSource {
  const source = HTMLSource.create(html)
  if (!source) throw new Error('The engine did not load')
  return source
}

/** The id `shown` marks the first element of a kind with. */
function idOf(source: HTMLSource, tag: string): number {
  const id = new RegExp(`<${tag} k="(\\d+)"`).exec(source.shown('k', { height: 900 }))?.[1]
  if (!id) throw new Error(`No <${tag}>`)
  return Number(id)
}

describe('HTMLSource', () => {
  test('gives back the text it was given', () => {
    expect(read(PAGE).text).toBe(PAGE)
    expect(read('').text).toBe('')
  })

  test('tells the states of an element and gives it others', () => {
    const source = read('<style>a:hover { top: 0 }</style><a>x</a>')
    const id = idOf(source, 'a')
    expect(source.states(id)).toEqual([
      {
        rule: 0,
        part: 0,
        parts: 1,
        media: [],
        states: [{ name: 'hover', element: id }],
        pseudo: null,
        reach: 1,
        declarations: [{ name: 'top', value: '0', important: false }]
      }
    ])
    const media = '(max-width: 600px)'
    expect(source.edit({ op: 'add-state', id, media, name: 'top', value: '1px' })).toBeUndefined()
    expect(source.states(id).flatMap((state) => state.media)).toEqual([
      { text: `@media ${media}`, min: null, max: 600 }
    ])
    expect(source.rules()[1]).toMatchObject({ min: null, max: 600 })
    source.edit({ op: 'state', id, rule: 0, name: 'left', value: '2px' })
    source.edit({ op: 'outrank', id, name: 'left', width: 1200 })
    expect(source.text).toContain('left: 2px !important')
    expect(source.edit({ op: 'remove-rule', id: 0, part: 0 })).toBeUndefined()
    expect(source.states(id)).toHaveLength(1)
  })

  test('tells what an element is styled by, and the rules that no element shows', () => {
    const source = read('<style>a { top: 0 } a::selection { color: red }</style><a>x</a>')
    const id = idOf(source, 'a')
    expect(source.styles(id).flatMap((state) => state.declarations)).toEqual([
      { name: 'top', value: '0', important: false }
    ])
    expect(source.rules().flatMap((rule) => rule.unread ?? [])).toHaveLength(1)
  })

  test('tells what wins for the elements in another while nothing is done to them', () => {
    const css = 'b { top: 0 } .on { top: 1px !important } b:hover { top: 2px }'
    const source = read(`<style>${css}</style><p><b class="on" style="top: 3px">x</b><b>y</b></p>`)
    const said = source.atRest(idOf(source, 'p'), ['top', 'left'], { width: 1200 })
    expect([...said.values()].map((values) => [...values])).toEqual([
      [['top', '1px']],
      [['top', '0']]
    ])
  })

  test('tells its rules, changes one and adds another beside it', () => {
    const source = read(PAGE)
    expect(source.rules()).toEqual([
      {
        selector: '.card',
        unread: [],
        around: [],
        declarations: [{ name: 'color', value: 'var(--ink)', important: false }]
      },
      {
        selector: '.card:hover',
        unread: [],
        around: [],
        declarations: [{ name: 'opacity', value: '.8', important: false }]
      }
    ])
    expect(source.edit({ op: 'rule', id: 1, name: 'opacity', value: '.5' })).toBeUndefined()
    expect(
      source.edit({ op: 'add-rule', id: 0, selector: '.card:focus', name: 'top', value: '1px' })
    ).toBeUndefined()
    expect(source.text).toBe(
      PAGE.replace('.8', '.5').replace(
        '.card { color: var(--ink) }',
        '.card { color: var(--ink) }\n  .card:focus { top: 1px; }'
      )
    )
    expect(source.edit({ op: 'rule', id: 9, name: 'top', value: '0' })).toBe('not-found')
  })

  test('changes only what an edit is about', () => {
    const source = read(PAGE)
    const card = idOf(source, 'div')
    expect(source.edit({ op: 'style', id: card, name: 'padding', value: '8px' })).toBeUndefined()
    expect(
      source.edit({ op: 'attribute', id: idOf(source, 'b'), name: 'title', value: 'a "b"' })
    ).toBeUndefined()
    expect(idOf(source, 'div')).toBe(card)
    expect(source.text).toBe(
      PAGE.replace("'go'", `'go' style="padding: 8px;"`).replace(
        '<b>',
        '<b title="a &quot;b&quot;">'
      )
    )
  })

  test('tells what an element and all in it are', () => {
    const source = read('<table><tr><td title="a &amp; b">1</td></table>')
    const table = source.outline().find((node) => source.element(node.id)?.name === 'table')
    if (!table) throw new Error('No table')
    const nodes = source.elements(table.id)
    expect(nodes.map((node) => node.name ?? node.text)).toEqual(['table', 'tbody', 'tr', 'td', '1'])
    expect(nodes.map((node) => node.written)).toEqual([true, false, true, true, true])
    expect(nodes[3]?.attributes).toEqual({ title: 'a & b' })
    expect(nodes[4]?.parent).toBe(nodes[3]?.id)
    expect(source.elements(999)).toEqual([])
    expect(source.element(999)).toBeUndefined()
  })

  test('says why it refuses an edit and stays as it was', () => {
    const source = read(PAGE)
    expect(source.edit({ op: 'remove', id: 999 })).toBe('not-found')
    expect(
      source.edit({ op: 'insert', id: idOf(source, 'b'), before: null, html: '</b></div>' })
    ).toBe('misread')
    expect(source.text).toBe(PAGE)
  })

  test('keeps pages apart and is undefined without the engine', () => {
    const first = read('<p>1</p>')
    const second = read('<p>2</p>')
    first.dispose()
    expect(read('<p>3</p>').text).toBe('<p>3</p>')
    expect(second.text).toBe('<p>2</p>')
    setEngineEnabled(false)
    try {
      expect(HTMLSource.create('<p>')).toBeUndefined()
    } finally {
      setEngineEnabled(true)
    }
  })
})
