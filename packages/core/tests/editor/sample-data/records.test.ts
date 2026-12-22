import { describe, expect, test } from 'bun:test'

import { createEditor, dataTarget, matchDataColumns, parseDataTable } from '@kalka/core/editor'
import { SceneGraph } from '@kalka/scene-graph'

/** A list of two product cards, each with a title, a seller, a price and a button. */
function shop() {
  const graph = new SceneGraph()
  const editor = createEditor({ graph })
  const page = editor.state.currentPageId
  const list = graph.createNode('FRAME', page, { name: 'Products', height: 200 })
  const cards = [0, 1].map((index) => {
    const card = graph.createNode('FRAME', list.id, { name: 'Card', y: index * 60, height: 50 })
    const title = graph.createNode('TEXT', card.id, { name: 'Product name', text: 'Item' })
    const seller = graph.createNode('TEXT', card.id, { name: 'Seller', text: 'John Doe' })
    const price = graph.createNode('TEXT', card.id, { text: '$29.00' })
    const button = graph.createNode('TEXT', card.id, { text: 'Buy' })
    return { card, title, seller, price, button }
  })
  return { graph, editor, list, cards }
}

describe('reading data', () => {
  test('reads CSV with quotes, separators inside them and semicolons', () => {
    const table = parseDataTable('name;price;note\n"Lamp; brass";49;"Says ""hi"""\nDesk;120;')
    expect(table?.columns).toEqual(['name', 'price', 'note'])
    expect(table?.rows).toEqual([
      { name: 'Lamp; brass', price: '49', note: 'Says "hi"' },
      { name: 'Desk', price: '120', note: '' }
    ])
  })

  test('finds the records in an API answer and spells out nested fields', () => {
    const table = parseDataTable(
      JSON.stringify({
        total: 2,
        data: [
          { title: 'Lamp', price: 49, seller: { name: 'Ada' }, tags: ['new', 'sale'] },
          { title: 'Desk', price: 120, seller: { name: 'Lin' } }
        ]
      })
    )
    expect(table?.columns).toEqual(['title', 'price', 'seller.name', 'tags'])
    expect(table?.rows[0]).toEqual({
      title: 'Lamp',
      price: '49',
      'seller.name': 'Ada',
      tags: 'new, sale'
    })
  })

  test('rejects what is not data', () => {
    expect(parseDataTable('')).toBeNull()
    expect(parseDataTable('{ not json')).toBeNull()
    expect(parseDataTable('only a header')).toBeNull()
  })
})

describe('filling with data', () => {
  test('matches columns by layer name, what the text holds and the values', () => {
    const { graph, list, cards } = shop()
    const target = dataTarget(graph, [list.id])
    const table = parseDataTable('id,title,seller,amount\n1,Lamp,Ada Byron,49')
    if (!target || !table) throw new Error('target and table')
    const columns = matchDataColumns(target, table)
    const first = cards[0]
    expect(columns.get(first?.title.id ?? '')).toBe('title')
    expect(columns.get(first?.seller.id ?? '')).toBe('seller')
    expect(columns.get(first?.price.id ?? '')).toBe('amount')
    expect(columns.get(first?.button.id ?? '')).toBeNull()
  })

  test('adds an item for each extra row, keeps the design’s formats, and undoes in one step', () => {
    const { graph, editor, list, cards } = shop()
    const table = parseDataTable(
      JSON.stringify([
        { title: 'Lamp', seller: 'Ada Byron', price: 49 },
        { title: 'Desk', seller: 'Lin Chen', price: 120.5 },
        { title: 'Chair', seller: 'Sam Roe', price: 80 }
      ])
    )
    const target = dataTarget(graph, [list.id])
    if (!target || !table) throw new Error('target and table')
    const changed = editor.fillWithData([list.id], table, matchDataColumns(target, table))
    expect(changed).toBeGreaterThan(0)

    const items = graph.getChildren(list.id)
    expect(items).toHaveLength(3)
    const texts = items.map((item) => graph.getChildren(item.id).map((node) => node.text))
    expect(texts).toEqual([
      ['Lamp', 'Ada Byron', '$49.00', 'Buy'],
      ['Desk', 'Lin Chen', '$120.50', 'Buy'],
      ['Chair', 'Sam Roe', '$80.00', 'Buy']
    ])

    editor.undoAction()
    expect(graph.getChildren(list.id)).toHaveLength(2)
    expect(graph.getNode(cards[1]?.seller.id ?? '')?.text).toBe('John Doe')
  })

  test('hides items no row is left for', () => {
    const { graph, editor, list, cards } = shop()
    const table = parseDataTable('title,seller\nLamp,Ada Byron')
    const target = dataTarget(graph, [list.id])
    if (!target || !table) throw new Error('target and table')
    editor.fillWithData([list.id], table, matchDataColumns(target, table))
    expect(graph.getNode(cards[0]?.card.id ?? '')?.visible).toBe(true)
    expect(graph.getNode(cards[1]?.card.id ?? '')?.visible).toBe(false)
  })
})
