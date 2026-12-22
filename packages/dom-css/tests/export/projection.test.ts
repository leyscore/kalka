import { describe, expect, test } from 'bun:test'

import { at, draw, ellipse, frame, size, words } from '#dom-css-tests/drawing'

import { SceneGraph, type GridTrack } from '@kalka/scene-graph'

import { exported, exportNode } from './exported'

describe('where a layer is', () => {
  test('is where it was put, in a frame that has no layout', () => {
    const { element, at: elementOf } = exported(
      frame('Switch', size(44, 24), ellipse('Knob', at(22, 2, 20, 20)))
    )
    expect(element.inlineStyle).toMatchObject({ position: 'relative', width: '44px' })
    expect(elementOf('Knob').inlineStyle).toMatchObject({
      position: 'absolute',
      left: '22px',
      top: '2px'
    })
  })

  test('is left to the layout, in a frame that has one', () => {
    const row = frame('Row', { layoutMode: 'HORIZONTAL' }, frame('Item', at(30, 0, 10, 10)))
    const { element, at: elementOf } = exported(row)
    expect(element.inlineStyle).not.toHaveProperty('position')
    expect(elementOf('Item').inlineStyle).not.toHaveProperty('position')
    // Flexbox would stretch the item, and auto layout does not.
    expect(element.inlineStyle).toMatchObject({ 'align-items': 'flex-start' })
  })

  // `left` is measured from the area that the layer has in the grid.
  test('has no grid area on top, when it was put somewhere in a grid that a page had', () => {
    const graph = new SceneGraph()
    const hero = draw(
      graph,
      graph.getPages()[0].id,
      frame('Hero', size(1440, 900), frame('Content', at(187, 40, 600, 200)))
    )
    const [content] = graph.getChildren(hero.id)
    graph.setNodeFieldsRaw(hero.id, {
      style: { display: 'grid', 'grid-template-columns': '[full-start] 1fr [main-start] 1fr' }
    })
    graph.setNodeFieldsRaw(content.id, {
      style: { 'grid-column': 'main', 'grid-row-start': '1', 'row-gap': '8px' }
    })
    const { inlineStyle } = exportNode(graph, hero).at('Content')
    expect(inlineStyle).toMatchObject({ position: 'absolute', left: '187px', 'row-gap': '8px' })
    expect(inlineStyle).not.toHaveProperty('grid-column')
    expect(inlineStyle).not.toHaveProperty('grid-row-start')
  })
})

describe('the size of a layer', () => {
  test('is left to what is in it, where the layer hugs that', () => {
    const { element, at: elementOf } = exported(
      frame(
        'Card',
        {
          ...size(240, 72),
          layoutMode: 'VERTICAL',
          primaryAxisSizing: 'HUG',
          counterAxisSizing: 'FIXED'
        },
        words('Title', 'Details', { ...size(60, 16), textAutoResize: 'WIDTH_AND_HEIGHT' }),
        ellipse('Knob', size(20, 20))
      )
    )
    expect(element.inlineStyle).toMatchObject({ width: '240px' })
    expect(element.inlineStyle).not.toHaveProperty('height')
    const title = elementOf('Title').inlineStyle
    expect(title).not.toHaveProperty('width')
    expect(title).not.toHaveProperty('height')
    expect(elementOf('Knob').inlineStyle).toMatchObject({ width: '20px', 'border-radius': '50%' })
  })

  const box = size(40, 50)
  const fr = (value: number): GridTrack => ({ sizing: 'FR', value })

  test('is a share of the row, or all of its height, where the layer fills it', () => {
    const { at: elementOf } = exported(
      frame(
        'Row',
        { ...size(300, 200), layoutMode: 'HORIZONTAL' },
        frame('Tall', { ...box, layoutAlignSelf: 'STRETCH' }),
        frame('Wide', { ...box, layoutGrow: 1 })
      )
    )
    const tall = elementOf('Tall').inlineStyle
    expect(tall).toMatchObject({ width: '40px', 'align-self': 'stretch', 'flex-shrink': '0' })
    // A height would keep it from stretching.
    expect(tall).not.toHaveProperty('height')
    // It takes its share of all the room, and not of what is left past its own width.
    const wide = elementOf('Wide').inlineStyle
    expect(wide).toMatchObject({
      height: '50px',
      'flex-grow': '1',
      'flex-basis': '0px',
      'min-width': '0px'
    })
    expect(wide).not.toHaveProperty('width')
  })

  test('is that of its cell on each axis that the layer fills, in a grid', () => {
    const { at: elementOf } = exported(
      frame(
        'Grid',
        { ...size(300, 200), layoutMode: 'GRID', gridTemplateColumns: [fr(1), fr(1)] },
        frame('Wide', { ...box, layoutGrow: 1 }),
        frame('Tall', { ...box, layoutAlignSelf: 'STRETCH' })
      )
    )
    expect(elementOf('Wide').inlineStyle).toMatchObject({ height: '50px' })
    expect(elementOf('Wide').inlineStyle).not.toHaveProperty('width')
    expect(elementOf('Tall').inlineStyle).toMatchObject({ width: '40px' })
    expect(elementOf('Tall').inlineStyle).not.toHaveProperty('height')
  })

  test('is the width of its column, for text that fills it', () => {
    const body = { ...size(40, 18), textAutoResize: 'HEIGHT', layoutAlignSelf: 'STRETCH' } as const
    const { at: elementOf } = exported(
      frame('Column', { ...size(300, 200), layoutMode: 'VERTICAL' }, words('Body', 'Text', body))
    )
    expect(elementOf('Body').inlineStyle).toMatchObject({ 'align-self': 'stretch' })
    expect(elementOf('Body').inlineStyle).not.toHaveProperty('width')
  })
})
