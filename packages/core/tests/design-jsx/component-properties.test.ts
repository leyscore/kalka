import { describe, expect, expectTypeOf, test } from 'bun:test'

import { drawn } from '#core-tests/helpers/drawn'

import { Component, ComponentSet, Frame, Instance, node, Rectangle, Text } from '@kalka/design-jsx'
import { SceneGraph, type ComponentPropertyDefinition, type SceneNode } from '@kalka/scene-graph'

import { computeAllLayouts } from '#core/layout'

const TITLE: ComponentPropertyDefinition = {
  id: 'title',
  name: 'Title',
  type: 'TEXT',
  defaultValue: 'Untitled'
}
const BADGE: ComponentPropertyDefinition = {
  id: 'badge',
  name: 'Badge',
  type: 'BOOLEAN',
  defaultValue: 'true'
}

const title = (propertyId = 'title') =>
  Text({ children: 'Untitled', propertyRefs: [{ propertyId, field: 'TEXT' }] })

/** A card whose title, which the badge property hides, is followed by a word of its own. */
async function card() {
  const propertyRefs = [
    { propertyId: 'title', field: 'TEXT' as const },
    { propertyId: 'badge', field: 'VISIBLE' as const }
  ]
  const children = [
    Text({ name: 'Line', children: 'Untitled', propertyRefs }),
    Text({ name: 'Line', children: 'Fixed' })
  ]
  return drawn(Component({ flex: 'col', w: 200, h: 'hug', properties: [TITLE, BADGE], children }))
}

test('only components define properties, and only instances set them', () => {
  type Properties<T extends (...args: never[]) => unknown> = Parameters<T>[0] extends infer P
    ? P['properties' & keyof P]
    : never
  expectTypeOf<Properties<typeof Component>>().toEqualTypeOf<
    SceneNode['componentPropertyDefinitions'] | undefined
  >()
  expectTypeOf<Properties<typeof Instance>>().toEqualTypeOf<
    SceneNode['componentPropertyAssignments'] | undefined
  >()
  expectTypeOf<Properties<typeof Frame>>().toEqualTypeOf<undefined>()
  expectTypeOf<Properties<typeof Text>>().toEqualTypeOf<undefined>()
})

describe('an instance', () => {
  test('is a copy of its component', async () => {
    const { graph, layer } = await drawn(
      Component({ name: 'Tag', children: Text({ children: 'New' }) })
    )
    const copy = await drawn(Instance({ component: layer.id }), { graph })
    expect([copy.layer.type, copy.layer.componentId]).toEqual(['INSTANCE', layer.id])
    expect(copy.children.map(({ text }) => text)).toEqual(['New'])
  })

  test('can say something else in a layer it names', async () => {
    const { graph } = await drawn(`
      <Component name="Price"><Text name="amount">0 €</Text></Component>
      <Instance of="Price" overrides={{ 'amount:text': '12 €' }} />`)
    const [copy] = graph.nodesOfType('INSTANCE')
    expect(graph.getChildren(copy.id).map(({ text }) => text)).toEqual(['12 €'])
  })

  test('keeps the properties it is given when its component changes', async () => {
    const { graph, layer, children } = await card()
    const properties = { title: 'L’été', badge: 'false' }
    const copy = await drawn(Instance({ of: layer.id, properties }), { graph })
    const lines = () => graph.getChildren(copy.layer.id).map(({ text, visible }) => [text, visible])
    const expected = [
      ['L’été', false],
      ['Fixed', true]
    ]
    expect(lines()).toEqual(expected)
    expect(copy.layer.componentPropertyAssignments).toEqual(properties)
    graph.syncInstances(layer.id)
    expect(lines()).toEqual(expected)
    expect([children[0].text, children[0].visible]).toEqual(['Untitled', true])
  })

  test('swaps the instance inside it', async () => {
    const graph = new SceneGraph()
    const [sun, moon] = await Promise.all(
      ['Sun', 'Moon'].map((name) => drawn(Component({ name, w: 16, h: 16 }), { graph }))
    )
    const icon = {
      id: 'icon',
      name: 'Icon',
      type: 'INSTANCE_SWAP',
      defaultValue: sun.layer.id
    } as const
    const propertyRefs = [{ propertyId: 'icon', field: 'INSTANCE_SWAP' as const }]
    const children = Instance({ of: sun.layer.id, propertyRefs })
    const button = await drawn(Component({ properties: [icon], children }), { graph })
    const copy = await drawn(
      Instance({ of: button.layer.id, properties: { icon: moon.layer.id } }),
      { graph }
    )
    const shown = () => graph.getChildren(copy.layer.id)[0].componentId
    expect(shown()).toBe(moon.layer.id)
    graph.syncInstances(button.layer.id)
    expect(shown()).toBe(moon.layer.id)
    expect(button.children[0].componentId).toBe(sun.layer.id)
  })

  test('of properties it cannot set draws nothing', async () => {
    const { graph, layer, children } = await card()
    const count = graph.nodeCount
    const refused: Record<string, string>[] = [
      { price: '3' },
      { badge: 'maybe' },
      { title: 'Set', price: '3' }
    ]
    for (const properties of refused) {
      await expect(drawn(Instance({ of: layer.id, properties }), { graph })).rejects.toThrow()
      expect([graph.nodeCount, children[0].text]).toEqual([count, 'Untitled'])
    }
    // Code can pass anything; the types only say what is right.
    const wrong = Instance({ of: layer.id, properties: { title: 7 } as never })
    await expect(drawn(wrong, { graph })).rejects.toThrow(
      'Invalid properties on <Instance>:\n× Invalid type: Expected string but received 7\n  → at title'
    )
  })
})

describe('a variant', () => {
  const tone: ComponentPropertyDefinition = {
    id: 'tone',
    name: 'tone',
    type: 'VARIANT',
    defaultValue: 'Calm',
    variantOptions: ['Calm', 'Loud']
  }

  test.each([
    ['found in the names of the components', [TITLE]],
    ['written out', [TITLE, tone]]
  ])('is chosen by a prop, its property %s', async (_, properties) => {
    const variants = ['Calm', 'Loud'].map((name) =>
      Component({ name: `tone=${name}`, children: title() })
    )
    const set = await drawn(ComponentSet({ properties, children: variants }))
    expect(set.layer.type).toBe('COMPONENT_SET')
    const definitions = set.layer.componentPropertyDefinitions
    expect(definitions).toContainEqual(TITLE)
    expect(definitions.filter(({ type }) => type === 'VARIANT')).toMatchObject([
      properties.includes(tone) ? tone : { name: 'tone' }
    ])

    const loud = Instance({ of: set.layer.id, tone: 'Loud', w: 90, properties: { title: 'Hey' } })
    const copy = await drawn(loud, { graph: set.graph })
    expect(copy.layer.componentId).toBe(set.children[1].id)
    expect(copy.children.map(({ text }) => text)).toEqual(['Hey'])
  })

  test('can have properties the other ones do not', async () => {
    const plain = Component({ name: 'kind=Plain', w: 60, h: 20 })
    const titled = Component({ name: 'kind=Titled', properties: [TITLE], children: title() })
    const set = await drawn(ComponentSet({ children: [plain, titled] }))
    const props = { of: set.layer.id, kind: 'Titled', properties: { title: 'Mine' } }
    const copy = await drawn(Instance(props), { graph: set.graph })
    expect(copy.children.map(({ text }) => text)).toEqual(['Mine'])
  })
})

describe('the size of an instance', () => {
  const box = Rectangle({ w: 25, h: 15 })

  test.each(['row', 'col'] as const)('is its own over a %s component', async (flex) => {
    const fixed = await drawn(Component({ flex, w: 260, h: 110, children: box }))
    const hugging = await drawn(Component({ flex, w: 'hug', h: 'hug', children: box }), fixed)
    const { graph } = fixed
    const narrow = await drawn(Instance({ of: fixed.layer.id, w: 130 }), { graph })
    const sized = await drawn(Instance({ of: hugging.layer.id, w: 130, h: 70 }), { graph })
    const filling = await drawn(
      Frame({
        flex: 'col',
        w: 240,
        h: 170,
        children: Instance({ of: fixed.layer.id, w: 'fill', h: 'fill' })
      }),
      { graph }
    )
    const sizes = () =>
      [narrow.layer, sized.layer, filling.children[0]].map(({ width, height }) => [width, height])
    const expected = [
      [130, 110],
      [130, 70],
      [240, 170]
    ]
    expect(sizes()).toEqual(expected)
    expect(narrow.layer).toMatchObject({ primaryAxisSizing: 'FIXED', counterAxisSizing: 'FIXED' })

    for (const { layer } of [fixed, hugging]) graph.syncInstances(layer.id)
    computeAllLayouts(graph)
    expect(sizes()).toEqual(expected)
  })
})

describe('properties are refused', () => {
  test.each(['frame', 'text', 'rectangle', 'icon', 'svg'])('on <%s>', async (tag) => {
    await expect(drawn(node(tag, { properties: [TITLE] }))).rejects.toThrow('Only components')
  })

  test('when two have the same ID, or two variants the same name', async () => {
    await expect(drawn(Component({ properties: [TITLE, TITLE] }))).rejects.toThrow('Duplicate')
    const variants = ['a', 'b'].map(
      (id) => ({ id, name: 'Tone', type: 'VARIANT', defaultValue: id }) as const
    )
    for (const element of [Component, ComponentSet])
      await expect(drawn(element({ properties: variants }))).rejects.toThrow(
        'Duplicate variant property names'
      )

    const renamed = await drawn(Component({ properties: [TITLE, { ...TITLE, id: 'subtitle' }] }))
    expect(renamed.layer.componentPropertyDefinitions.map(({ id }) => id)).toEqual([
      'title',
      'subtitle'
    ])
  })

  test.each([
    ['that is not there', { propertyId: 'price', field: 'TEXT' }],
    ['of another kind', { propertyId: 'badge', field: 'TEXT' }],
    ['of another kind', { propertyId: 'title', field: 'VISIBLE' }]
  ] as const)('to a layer deep in the component that uses one %s: %p', async (_, reference) => {
    const text = Text({ children: 'Untitled', propertyRefs: [reference] })
    const component = Component({ properties: [TITLE, BADGE], children: Frame({ children: text }) })
    await expect(drawn(component)).rejects.toThrow(/component property/i)
  })

  test('to a component in another one, but not to the components of a set', async () => {
    const inner = Component({ name: 'tone=Calm', children: Frame({ children: title() }) })
    await expect(drawn(Component({ properties: [TITLE], children: inner }))).rejects.toThrow(
      'Unknown component property reference: title'
    )
    const set = await drawn(ComponentSet({ properties: [TITLE], children: inner }))
    expect(set.children.map(({ type }) => type)).toEqual(['COMPONENT'])
  })
})
