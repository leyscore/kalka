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
