import { describe, expect, test } from 'bun:test'

import { computeAllLayouts } from '@kalka/core'

import { box, ids, type Look, names, place, Script } from '../helpers/script'

/** A script with layers side by side in a frame. */
function row() {
  const figma = new Script()
  const frame = figma.draw('FRAME', { size: [800, 600] })
  const square = (name: string, x: number) =>
    figma.draw('RECTANGLE', { name, at: [x, 0], size: [50, 50], inside: frame })
  return { figma, frame, square, order: () => names(frame.children) }
}

const hugging = (look: Look = {}) => ({
  layoutMode: 'HORIZONTAL',
  primaryAxisSizingMode: 'AUTO',
  counterAxisSizingMode: 'AUTO',
  ...look
})

// Orders, places and looks were recorded with the same scripts in Figma desktop 126.
describe('createComponentFromNode', () => {
  test('turns a frame into a component with its place, look and layers', () => {
    const { figma, frame, square, order } = row()
    square('a', 0)
    const source = figma.draw('FRAME', {
      name: 'MyButton',
      at: [100, 0],
      size: [200, 50],
      cornerRadius: 4,
      inside: frame
    })
    const inner = figma.draw('ELLIPSE', { name: 'Background', inside: source })
    square('z', 300)

    const component = figma.createComponentFromNode(source)

    expect(order()).toEqual(['a', 'MyButton', 'z'])
    expect(component).toMatchObject({ type: 'COMPONENT', cornerRadius: 4, clipsContent: true })
    expect(box(component)).toEqual([100, 0, 200, 50])
    expect(ids(component.children)).toEqual([inner.id])
    expect(source.removed).toBe(true)
    expect(figma.getNodeById(source.id)).toBeNull()
  })

  test('wraps any other layer in a white component named after it', () => {
    const { figma, square, order } = row()
    square('a', 0)
    const layer = square('r', 100)
    square('z', 300)
    const component = figma.createComponentFromNode(layer)
    expect(component).toMatchObject({ type: 'COMPONENT', name: 'r' })
    expect(component.fills[0]?.color).toMatchObject({ r: 1, g: 1, b: 1 })
    expect(box(component)).toEqual([100, 0, 50, 50])
    expect(order()).toEqual(['a', 'r', 'z'])
    expect(ids(component.children)).toEqual([layer.id])
    expect(place(layer)).toEqual([0, 0])
  })

  test('replaces a group with a component that has no fill', () => {
    const { figma, frame, square, order } = row()
    square('a', 0)
    const members = [square('b', 100), square('c', 200)]
    square('d', 300)
    const group = figma.group(members, frame, 1)
    group.name = 'grp'
    const component = figma.createComponentFromNode(group)
    expect(order()).toEqual(['a', 'grp', 'd'])
    expect(component.fills).toEqual([])
    expect(ids(component.children)).toEqual(ids(members))
    expect(members.map(({ x }) => x)).toEqual([0, 100])
    expect(group.removed).toBe(true)
  })

  test('keeps the variables and modes of the frame', () => {
    const figma = new Script()
    const { id, defaultModeId } = figma.createVariableCollection('Radii')
    const radius = figma.createVariable('radius/md', 'FLOAT', id, 8)
    const frame = figma.draw('FRAME', { cornerRadius: 8 })
    figma.bindVariable(frame.id, 'cornerRadius', radius.id)
    const variableModes = { [id]: defaultModeId }
    figma.graph.updateNode(frame.id, { variableModes })
    expect(figma.stored(figma.createComponentFromNode(frame))).toMatchObject({
      boundVariables: { cornerRadius: radius.id },
      variableModes
    })
  })

  test('keeps hugging its layers when its padding changes', () => {
    const figma = new Script()
    const frame = figma.draw('FRAME', hugging())
    figma.draw('RECTANGLE', { size: [40, 20], inside: frame })
    computeAllLayouts(figma.graph, frame.id)
    const component = figma.createComponentFromNode(frame)
    expect(figma.stored(component)).toMatchObject({
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    expect(box(component).slice(2)).toEqual([40, 20])
    const padding = { paddingLeft: 20, paddingRight: 20, paddingTop: 10, paddingBottom: 10 }
    Object.assign(component, padding)
    computeAllLayouts(figma.graph, component.id)
    expect(box(component).slice(2)).toEqual([80, 40])
  })
})

describe('combineAsVariants', () => {
  /** A script with a component for each name. */
  function components(...variants: string[]) {
    const figma = new Script()
    const made = variants.map((name) => figma.draw('COMPONENT', { name, size: [100, 40] }))
    return { figma, made }
  }

  test.each([
    [
      'the folder names the set and the rest one property',
      ['Button/Primary', 'Button/Secondary'],
      { name: 'Button', children: ['Primary', 'Secondary'] },
      { Variant: ['Primary', 'Secondary'] }
    ],
    [
      'Property=Value names give every property its values, as Figma names variants',
      ['State=Off, Size=Small', 'State=On, Size=Small', 'State=On, Size=Large'],
      { children: ['State=Off, Size=Small', 'State=On, Size=Small', 'State=On, Size=Large'] },
      { State: ['Off', 'On'], Size: ['Small', 'Large'] }
    ]
  ])(
    '%s',
    (_rule, variants, { children, ...look }: { name?: string; children: string[] }, options) => {
      const { figma, made } = components(...variants)
      const set = figma.combineAsVariants(made, figma.currentPage)
      expect(set).toMatchObject({ type: 'COMPONENT_SET', ...look })
      expect(names(set.children)).toEqual(children)
      const definitions = figma.stored(set).componentPropertyDefinitions
      const read = definitions.map((property) => [property.name, property.variantOptions])
      expect(Object.fromEntries(read)).toEqual(options)
      expect(read).toHaveLength(Object.keys(options).length)
    }
  )

  test('each variant keeps its own values', () => {
    const { figma, made } = components('State=Off, Size=Small', 'State=On, Size=Large')
    figma.combineAsVariants(made, figma.currentPage)
    const values = made.map((variant) => figma.stored(variant).componentPropertyValues)
    expect(values[1]).toEqual({ State: 'On', Size: 'Large' })
  })

  test('takes a single component, and the parent to put the set in', () => {
    const { figma, made } = components('Only')
    const frame = figma.draw('FRAME')
    const set = figma.combineAsVariants(made, frame)
    expect(set.parent?.id).toBe(frame.id)
    expect(ids(set.children)).toEqual(ids(made))
  })

  test('goes at the index asked for, and moves nothing on the canvas', () => {
    const figma = new Script()
    const before = figma.draw('FRAME')
    const made = [
      figma.draw('COMPONENT', { at: [120, 80] }),
      figma.draw('COMPONENT', { at: [260, 160] })
    ]
    const transforms = () => made.map((component) => component.absoluteTransform)
    const original = transforms()
    const set = figma.combineAsVariants(made, figma.currentPage, 0)
    expect(ids(figma.currentPage.children)).toEqual([set.id, before.id])
    expect(transforms()).toEqual(original)
  })

  test('refuses nothing, the same component twice, and other layers', () => {
    const { figma, made } = components('Only')
    const [only] = made
    const combine = (nodes: unknown[]) => () =>
      figma.combineAsVariants(nodes as (typeof only)[], figma.currentPage)
    expect(combine([])).toThrow()
    expect(combine([only, only])).toThrow('distinct')
    expect(combine([only, figma.draw('FRAME')])).toThrow()
  })
})
