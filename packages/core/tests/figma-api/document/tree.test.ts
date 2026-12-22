import { describe, expect, test } from 'bun:test'

import type { FigmaNodeProxy } from '@kalka/core/figma-api'

import { ids, names, paint, Script } from '../helpers/script'

describe('moving layers', () => {
  function family() {
    const figma = new Script()
    const parent = figma.draw('FRAME')
    const [a, b, c] = ['a', 'b', 'c'].map((name) => figma.draw('RECTANGLE', { name }))
    return { parent, a, b, c }
  }

  test('appendChild puts a layer in a parent, at the end each time', () => {
    const { parent, a, b } = family()
    parent.appendChild(a)
    expect(a.parent?.id).toBe(parent.id)
    parent.appendChild(b)
    expect(names(parent.children)).toEqual(['a', 'b'])
    parent.appendChild(a)
    expect(names(parent.children)).toEqual(['b', 'a'])
  })

  test('insertChild puts it where asked', () => {
    const { parent, a, b, c } = family()
    for (const layer of [a, b]) parent.appendChild(layer)
    parent.insertChild(1, c)
    expect(names(parent.children)).toEqual(['a', 'c', 'b'])
  })

  test('remove takes it out of the document', () => {
    const figma = new Script()
    const frame = figma.draw('FRAME')
    expect(frame.removed).toBe(false)
    frame.remove()
    expect(frame.removed).toBe(true)
    expect(figma.getNodeById(frame.id)).toBeNull()
  })

  test('clone copies a layer with its look and its own layers', () => {
    const figma = new Script()
    const original = figma.draw('FRAME', { name: 'Original', fills: [paint(1, 0, 0)] })
    const child = figma.draw('RECTANGLE', { name: 'Child', inside: original })
    const copy = original.clone()
    expect(copy).toMatchObject({ name: 'Original', fills: [{ color: { r: 1 } }] })
    expect(names(copy.children)).toEqual(['Child'])
    expect([original.id, child.id]).not.toContain(copy.id)
    expect(ids(copy.children)).not.toContain(child.id)
  })
})

describe('searching layers', () => {
  /** Container > (Box, Card > Title, Dot) */
  function container() {
    const figma = new Script()
    const root = figma.draw('FRAME', { name: 'Container' })
    figma.draw('RECTANGLE', { name: 'Box', inside: root })
    const card = figma.draw('FRAME', { name: 'Card', inside: root })
    figma.draw('TEXT', { name: 'Title', characters: 'Title', inside: card })
    figma.draw('RECTANGLE', { name: 'Dot', inside: root })
    return { figma, root, card }
  }
  const rectangle = (layer: FigmaNodeProxy) => layer.type === 'RECTANGLE'
  const title = (layer: FigmaNodeProxy) => layer.name === 'Title'

  test('findAll goes through every level, with or without a test', () => {
    const { root } = container()
    expect(root.findAll(title).map((text) => text.characters)).toEqual(['Title'])
    expect(names(root.findAll())).toEqual(['Box', 'Card', 'Title', 'Dot'])
  })

  test('findOne stops at the first', () => {
    expect(container().root.findOne(rectangle)?.name).toBe('Box')
  })

  test('findChild and findChildren stay on one level', () => {
    const { root, card } = container()
    expect(root.findChild(title)).toBeNull()
    expect(card.findChild(title)?.name).toBe('Title')
    expect(names(root.findChildren(rectangle))).toEqual(['Box', 'Dot'])
    expect(card.findChildren(rectangle)).toEqual([])
  })

  test.each([
    [['RECTANGLE'], ['Box', 'Dot']],
    [
      ['FRAME', 'TEXT'],
      ['Container', 'Card', 'Title']
    ]
  ] as const)('findAllWithCriteria finds the %p layers', (types, found) => {
    const { figma } = container()
    expect(names(figma.currentPage.findAllWithCriteria({ types: [...types] }))).toEqual([...found])
  })
})
