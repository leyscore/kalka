import { describe, expect, test } from 'bun:test'

import type { SceneGraph } from '@kalka/scene-graph'

import type { PenNode } from '../src'
import { importNodes, layer } from './import'

const BUTTON: PenNode = {
  id: 'button',
  type: 'frame',
  name: 'Button',
  reusable: true,
  width: 180,
  height: 48,
  gap: 6,
  padding: [12, 24],
  alignItems: 'center',
  fill: '#ffffff',
  cornerRadius: 24,
  effect: { type: 'shadow', blur: 4 },
  children: [
    { id: 'icon', type: 'rectangle', name: 'Icon', width: 16, height: 16 },
    { id: 'label', type: 'text', name: 'Label', content: 'Button', fill: '#ffffff' }
  ]
}

/** The layers in an instance, by the layer of the component each one copies. */
function copiesIn(graph: SceneGraph, id: string) {
  const copies = layer(graph, id).childIds.map((childId) => layer(graph, childId))
  return new Map(copies.map((copy) => [copy.componentId, copy]))
}

function use(ref: Partial<PenNode>, ...more: PenNode[]) {
  return importNodes([{ id: 'use', type: 'ref', ref: 'button', ...ref }, BUTTON, ...more])
}

test('an instance has the size, the layout and the look of its component', () => {
  const graph = use({})

  expect(layer(graph, 'use')).toMatchObject({
    type: 'INSTANCE',
    componentId: 'button',
    width: 180,
    height: 48,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisAlign: 'CENTER',
    itemSpacing: 6,
    paddingLeft: 24,
    cornerRadius: 24,
    fills: [{ color: { r: 1, g: 1, b: 1 } }],
    effects: [{ radius: 4 }]
  })
  expect([...copiesIn(graph, 'use').values()].map(({ name }) => name)).toEqual(['Icon', 'Label'])
})

test('what the instance sets itself stays', () => {
  expect(
    layer(use({ width: 300, padding: 0, fill: '#000000', cornerRadius: 1 }), 'use')
  ).toMatchObject({
    width: 300,
    height: 48,
    paddingLeft: 0,
    cornerRadius: 1,
    fills: [{ color: { r: 0, g: 0, b: 0 } }]
  })
  expect(layer(use({ layout: 'none' }), 'use').layoutMode).toBe('NONE')
})

test('an instance inside a component is filled wherever that component is used', () => {
  const card: PenNode = {
    id: 'card',
    type: 'frame',
    reusable: true,
    children: [{ id: 'inner', type: 'ref', ref: 'button' }]
  }
  const graph = importNodes([BUTTON, card, { id: 'use', type: 'ref', ref: 'card' }])

  const inner = copiesIn(graph, 'use').get('inner')

  expect(inner?.type).toBe('INSTANCE')
  expect(inner?.childIds).toHaveLength(2)
})

test('an instance of a missing component is left empty', () => {
  const graph = importNodes([{ id: 'use', type: 'ref', ref: 'gone' }])

  expect(layer(graph, 'use')).toMatchObject({ componentId: 'gone', childIds: [], width: 100 })
})

describe('an instance’s descendants', () => {
  test('change its own copies, not the component', () => {
    const graph = use({
      descendants: {
        label: { content: 'Send', fill: '#000000', x: 3, name: 'Action' },
        icon: { enabled: false, width: 20, height: 'fit_content', rotation: 45 }
      }
    })
    const copies = copiesIn(graph, 'use')

    expect(copies.get('label')).toMatchObject({
      text: 'Send',
      x: 3,
      name: 'Action',
      fills: [{ color: { r: 0, g: 0, b: 0 } }]
    })
    expect(copies.get('icon')).toMatchObject({
      visible: false,
      width: 20,
      height: 16,
      rotation: 45
    })
    expect(layer(graph, 'label')).toMatchObject({ text: 'Button', name: 'Label' })
  })

  test('take the place of a copy’s children', () => {
    const slot: PenNode = {
      id: 'panel',
      type: 'frame',
      reusable: true,
      children: [{ id: 'slot', type: 'frame', children: [{ id: 'old', type: 'rectangle' }] }]
    }
    const graph = importNodes([
      slot,
      {
        id: 'use',
        type: 'ref',
        ref: 'panel',
        descendants: { slot: { children: [{ id: 'new', type: 'ellipse' }] } }
      }
    ])

    expect(copiesIn(graph, 'use').get('slot')?.childIds).toEqual(['new'])
    expect(layer(graph, 'slot').childIds).toEqual(['old'])
  })

  test('are added when they are new and whole, and passed over when they are not', () => {
    const graph = use({
      descendants: {
        added: { id: 'added', type: 'rectangle', width: 8 },
        unknown: { content: 'Nowhere' }
      }
    })

    expect(layer(graph, 'use').childIds).toHaveLength(3)
    expect(layer(graph, 'added')).toMatchObject({ parentId: 'use', width: 8 })
  })
})
