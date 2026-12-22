import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { at, box, component, doAndUndo, frame, stage } from '#core-tests/helpers/stage'

import { FigmaAPI } from '@kalka/core/figma-api'

// What Figma desktop 126 makes of a selection.

const WHITE = { r: 1, g: 1, b: 1, a: 1 }

describe('Create component', () => {
  type Made = [string, selection: string[], name: string, stack: unknown[]]
  const made: Made[] = [
    ['one layer goes by its name', ['B'], 'B', ['A', ['B', ['B']], 'C', 'D']],
    [
      'several go where the topmost was',
      ['A', 'C'],
      'Component 1',
      ['B', ['Component 1', ['A', 'C']], 'D']
    ]
  ]
  test.each(made)('on a white ground: %s', (_, selection, name, layers) => {
    const { editor, select, result, stack } = stage([box('A'), box('B'), box('C'), box('D')])
    select(...selection)
    editor.createComponentFromSelection()
    expect(result()).toMatchObject({ type: 'COMPONENT', name })
    expect(result().fills.map(({ color }) => color)).toEqual([WHITE])
    expect(stack()).toEqual(layers as never)
  })

  test('a group becomes the component itself, without a ground', () => {
    const { editor, select, result, stack } = stage([box('A'), box('B'), box('C'), box('D')])
    select('B', 'C')
    editor.groupSelected()
    const { id } = result()
    editor.createComponentFromSelection()
    expect(result()).toMatchObject({ type: 'COMPONENT', name: 'Group 1', fills: [], id })
    expect(stack()).toEqual(['A', ['Group 1', ['B', 'C']], 'D'])
  })
})

describe('Create component in an instance', () => {
  function placed() {
    const drawn = stage([component('Card', {}, frame('Body', {}, frame('Media')))])
    const { graph } = drawn.editor
    const body = () => {
      const { id } = drawn.place('Card', 'Placed')
      return expectDefined(graph.getChildren(id)[0], 'the copy of the body')
    }
    return { ...drawn, graph, body }
  }

  test('does nothing to a layer that comes from the component', () => {
    const { editor, body } = placed()
    const { id } = body()
    editor.select([id])
    editor.createComponentFromSelection()
    expect(editor.createMultipleComponents()).toEqual([])
    expect(editor.graph.getNode(id)?.type).toBe('FRAME')
    expect(editor.undo.canUndo).toBe(false)
    expect([...editor.state.selectedIds]).toEqual([id])
  })

  test('makes a frame in a slot its own, until that is undone', () => {
    const { editor, graph, id, select, body } = placed()
    select('Body')
    editor.createSlot()
    const slot = body()
    editor.select(slot.childIds)
    const look = () => graph.getChildren(slot.id).map((each) => [each.type, each.componentId])
    expect(look()).toEqual([['FRAME', id('Media')]])
    const made = doAndUndo(editor, look, () => editor.createComponentFromSelection())
    expect(made).toEqual([['COMPONENT', null]])
  })
})

describe('Combine as variants', () => {
  test('leaves 20 around them, in a dashed purple outline', () => {
    const { editor, select, layer } = stage([
      component('v=a', at(200, 0, 60, 60)),
      component('v=b', at(300, 50, 60, 60))
    ])
    select('v=a', 'v=b')
    editor.createComponentSetFromComponents()
    const set = editor.graph.getNode(layer('v=a').parentId ?? '')
    expect(set).toMatchObject({ type: 'COMPONENT_SET', ...at(180, -20, 200, 150) })
    expect(set).toMatchObject({ fills: [], cornerRadius: 5 })
    expect(set?.strokes).toMatchObject([{ weight: 1, align: 'INSIDE', dashPattern: [10, 5] }])
    expect(layer('v=a')).toMatchObject({ x: 20, y: 20 })
    expect(layer('v=b')).toMatchObject({ x: 120, y: 70 })
  })

  test('from a plugin fits them exactly, with no outline', () => {
    const { editor, page } = stage([])
    const figma = new FigmaAPI(editor.graph)
    figma.currentPage = figma.wrapNode(page)
    const variants = [
      { name: 'v=a', x: 200, y: 0 },
      { name: 'v=b', x: 300, y: 50 }
    ].map((look) => {
      const variant = Object.assign(figma.createComponent(), look)
      variant.resize(60, 60)
      return variant
    })
    const set = figma.combineAsVariants(variants, figma.currentPage)
    expect([set.x, set.y, set.width, set.height]).toEqual([200, 0, 160, 110])
    expect([set.fills, set.strokes]).toEqual([[], []])
    expect(variants.map(({ x, y }) => [x, y])).toEqual([
      [0, 0],
      [100, 50]
    ])
  })
})
