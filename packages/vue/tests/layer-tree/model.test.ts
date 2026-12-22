import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages, type Sketch } from '#vue-tests/shared/input/stage'

import {
  createLayerTreeIndex,
  layerSelectionForTarget,
  patchLayerNode,
  visibleLayerRows
} from '@kalka/vue'

afterEach(strikeStages)

const BOX: Sketch = ['RECTANGLE', [0, 0, 50, 50]]
const frame = (holds: Record<string, Sketch>): Sketch => ['FRAME', [0, 0, 100, 100], {}, holds]

describe('the tree of a page', () => {
  function tree(sketches: Record<string, Sketch>) {
    const s = setStage(sketches)
    const { byId, items } = createLayerTreeIndex(s.editor.graph, s.page)
    const model = { byId, items: items() }
    const rows = (...expanded: string[]) =>
      visibleLayerRows(model.items, new Set(expanded.map(s.id))).map(
        ({ node, level }) => `${level} ${node.name}`
      )
    return { s, model, rows }
  }

  test('starts with the layer in front, without those that only define styles', () => {
    const { s, model, rows } = tree({
      card: frame({ title: BOX }),
      style: ['RECTANGLE', [0, 0, 1, 1], { internalOnly: true }],
      badge: BOX
    })
    expect(rows('card')).toEqual(['1 badge', '1 card', '2 title'])
    expect(rows('card')).toHaveLength(3)
    expect(model.byId.get(s.id('title'))?.name).toBe('title')
    expect(model.byId.has(s.id('style'))).toBe(false)
  })

  test('shows the layers of the frames that are open', () => {
    const { rows } = tree({ card: frame({ row: frame({ label: BOX }) }) })
    expect(rows()).toEqual(['1 card'])
    expect(rows('row')).toEqual(['1 card'])
    expect(rows('card', 'row')).toEqual(['1 card', '2 row', '3 label'])
  })

  test('keeps the item of a layer that changes, and says if there was a change', () => {
    const { s, model } = tree({ box: BOX })
    const [item] = model.items
    s.editor.graph.updateNode(s.id('box'), { name: 'Hidden box', visible: false })
    expect(patchLayerNode(item, s.layer('box'))).toBe(true)
    expect(model.byId.get(s.id('box'))).toBe(item)
    expect(item).toMatchObject({ name: 'Hidden box', visible: false })
    expect(patchLayerNode(item, s.layer('box'))).toBe(false)
  })
})

describe('a click on a row of a, b, c and d', () => {
  test.each([
    ['with Shift takes all from the last one clicked', 'a', 'a', 'c', 'range', 'a b c'],
    ['with both keys does too', 'a', 'a', 'c', 'range additive', 'a b c'],
    ['with Command takes away a selected one', 'a b', 'a', 'b', 'additive', 'a'],
    ['selects it alone if the last one clicked is out of sight', 'a', 'x', 'd', 'range', 'd']
  ])('%s', (_, selected, anchor, target, keys, after) => {
    const chosen = layerSelectionForTarget(
      target,
      { range: keys.includes('range'), additive: keys.includes('additive') },
      { rows: ['a', 'b', 'c', 'd'], selected: new Set(selected.split(' ')), anchor }
    )
    expect([...chosen].join(' ')).toBe(after)
  })
})
