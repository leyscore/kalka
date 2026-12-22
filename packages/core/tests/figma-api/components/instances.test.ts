import { describe, expect, test } from 'bun:test'

import type { FigmaComponentNode, FigmaNodeProxy } from '@kalka/core/figma-api'
import { getInstanceOverride, hasInstanceOverride } from '@kalka/scene-graph'

import { box, ids, type Look, names, paint, Script, write } from '../helpers/script'

/** A component with one text layer. */
function labelled(figma: Script, name: string, characters: string, look: Look = {}) {
  const component = figma.draw('COMPONENT', { name, ...look })
  const label = figma.draw('TEXT', { name: 'Label', characters, inside: component })
  return { component, label }
}

describe('an instance', () => {
  test('knows its component, at once or later', async () => {
    const component = new Script().draw('COMPONENT', { size: [200, 40] })
    const instance = component.createInstance()
    expect(instance.type).toBe('INSTANCE')
    expect(instance.mainComponent?.id).toBe(component.id)
    expect((await instance.getMainComponentAsync())?.id).toBe(component.id)
    expect(await component.getMainComponentAsync()).toBeNull()
  })

  test('detaches into a frame with its content, and leaves the component alone', () => {
    const figma = new Script()
    const { component } = labelled(figma, 'Card', 'Default', { size: [80, 40] })
    const instance = component.createInstance()
    instance.x = 200
    const frame = instance.detachInstance()
    expect(frame).toMatchObject({ id: instance.id, type: 'FRAME', mainComponent: null })
    expect(box(frame)).toEqual([200, instance.y, 80, 40])
    expect(names(frame.children)).toEqual(['Label'])
    expect(component.type).toBe('COMPONENT')
  })

  test('swaps its component for another', () => {
    const figma = new Script()
    const instance = labelled(figma, 'Primary', 'One').component.createInstance()
    const { component: other, label } = labelled(figma, 'Secondary', 'Two')
    label.name = 'Icon'
    instance.swapComponent(other)
    expect(instance.mainComponent?.id).toBe(other.id)
    expect(instance.name).toBe('Secondary')
    expect(names(instance.children)).toEqual(['Icon'])
  })

  test('is needed to detach and to swap, and a component to swap for', () => {
    const figma = new Script()
    const component = figma.draw('COMPONENT')
    const frame: FigmaNodeProxy = figma.draw('FRAME')
    const only = (method: string) => `${method}() can only be called on instances`
    expect(() => frame.detachInstance()).toThrow(only('detachInstance'))
    expect(() => frame.swapComponent(component)).toThrow(only('swapComponent'))
    expect(() => component.createInstance().swapComponent(frame)).toThrow(
      'swapComponent() needs a component'
    )
  })
})

describe('component properties', () => {
  function badge() {
    const figma = new Script()
    const { component, label } = labelled(figma, 'Badge', 'Default')
    const dot = figma.draw('FRAME', { name: 'Dot', inside: component })
    const text = component.addComponentProperty('Label', 'TEXT', 'Default')
    const visible = component.addComponentProperty('Visible', 'BOOLEAN', true)
    label.componentPropertyReferences = { characters: text }
    dot.componentPropertyReferences = { visible }
    return { figma, component, dot, text, visible }
  }

  test('give instances a default that they can change', () => {
    const { component, dot, text, visible } = badge()
    expect(component.componentPropertyDefinitions[text]?.defaultValue).toBe('Default')
    expect(component.componentPropertyReferences).toEqual({})
    expect(dot.componentPropertyReferences).toEqual({ visible })
    const instance = component.createInstance()
    const values = () => [text, visible].map((key) => instance.componentProperties[key]?.value)
    expect(values()).toEqual(['Default', true])
    instance.setProperties({ [text]: 'Updated', [visible]: false })
    expect(values()).toEqual(['Updated', false])
  })

  test('can be renamed and deleted', () => {
    const { component, visible } = badge()
    const shown = component.editComponentProperty(visible, { name: 'Shown' })
    expect(shown).toStartWith('Shown#')
    expect(component.componentPropertyDefinitions[shown]).toBeDefined()
    component.deleteComponentProperty(shown)
    expect(component.componentPropertyDefinitions[shown]).toBeUndefined()
  })

  // Tried in Figma 126. The instance must be in the component itself and have properties to show.
  // The copies of it in other instances only repeat the answer.
  test('are exposed by an instance inside another component', () => {
    const { figma, component } = badge()
    const card = figma.draw('COMPONENT')
    const nest = (of: FigmaComponentNode) => {
      const nested = of.createInstance()
      card.appendChild(nested)
      return nested
    }
    const expose = (instance: { isExposedInstance: boolean }, exposed: boolean) => () => {
      instance.isExposedInstance = exposed
    }
    expect(expose(component.createInstance(), true)).toThrow(
      'Instance must be contained within a component or component set to be exposed.'
    )
    expect(expose(nest(figma.draw('COMPONENT')), true)).toThrow(
      'Can only expose instances that have exposed nested instances'
    )

    const action = nest(component)
    expose(action, true)()
    expect(action.isExposedInstance).toBe(true)
    const placed = card.createInstance()
    const [copy] = placed.exposedInstances
    expect(copy.isExposedInstance).toBe(true)
    expect(expose(copy, false)).toThrow('Can only expose primary instances.')
    expose(action, false)()
    expect(placed.exposedInstances).toEqual([])
  })
})

describe('edits inside an instance', () => {
  test('outlive a change of the component', () => {
    const figma = new Script()
    const { component, label } = labelled(figma, 'Card', 'Default')
    const dot = figma.draw('RECTANGLE', { size: [24, 24], inside: component })
    const [text, copy] = component.createInstance().children
    text.characters = 'Custom'
    copy.name = 'renamed'
    copy.resize(32, 32)
    copy.fills = []
    const overridden = (layer: FigmaNodeProxy, field: string) =>
      hasInstanceOverride(figma.graph, layer.id, field)
    expect(overridden(text, 'text')).toBe(true)
    expect(['name', 'width', 'fills'].map((field) => overridden(copy, field))).toEqual([
      true,
      true,
      true
    ])

    label.characters = 'Updated default'
    dot.name = 'component child'
    dot.resize(40, 40)
    figma.graph.syncInstances(component.id)
    expect(text.characters).toBe('Custom')
    expect(copy).toMatchObject({ name: 'renamed', width: 32, fills: [] })
  })

  test('are recorded on the instance, for a layer that is its own too', () => {
    const figma = new Script()
    const icon = figma.draw('COMPONENT', { size: [16, 16] })
    const instance = icon.createInstance()
    const { id } = figma.graph.createNode('VECTOR', instance.id, { componentId: icon.id })
    const vector = figma.wrapNode(id)
    write(vector, 'fills', [paint(0, 0, 1)])
    const { instanceOverrides } = figma.stored(instance)
    expect(getInstanceOverride(instanceOverrides, instance.id, id, 'fills')).toBe(true)
  })

  test('are not recorded outside an instance', () => {
    const figma = new Script()
    const frame = figma.draw('FRAME', { fills: [paint(1, 0, 0)] })
    expect(figma.stored(frame).instanceOverrides.self.size).toBe(0)
  })

  test('include the text style, which other instances take from the component', () => {
    const figma = new Script()
    const { graph } = figma
    const [heading, body] = ['Heading', 'Body'].map((name) => {
      const style = figma.draw('TEXT', { name, characters: 'Ag' })
      graph.updateNode(style.id, { sharedStyleType: 'TEXT' })
      return style.id
    })
    const { component, label } = labelled(figma, 'Card', 'Title')
    const titles = [component, component].map((card) => card.createInstance().children[0])
    write(titles[0], 'textStyleId', heading)
    expect(hasInstanceOverride(graph, titles[0].id, 'textStyleId')).toBe(true)

    graph.updateNode(label.id, { textStyleId: body })
    graph.syncInstances(component.id)
    expect(titles.map((title) => figma.stored(title).textStyleId)).toEqual([heading, body])
  })
})

describe('exposeInstanceSwap', () => {
  function icons(count: number) {
    const figma = new Script()
    const candidates = Array.from({ length: count }, (_, index) =>
      figma.draw('COMPONENT', { name: `Icon/${index}`, size: [16, 16] })
    )
    /** A component with an instance of the first icon. */
    const host = (name: string) => {
      const component = figma.draw('COMPONENT', { name, size: [120, 40] })
      const slot = candidates[0].createInstance()
      component.appendChild(slot)
      return { component, slot }
    }
    return { figma, candidates, host }
  }

  test('lets the instances of a component choose its icon', () => {
    const { figma, candidates, host } = icons(2)
    const { component, slot } = host('Button')
    const owner = figma.exposeInstanceSwap([slot], candidates, 'Icon')
    expect(owner.id).toBe(component.id)
    const [property, ...others] = figma.stored(component).componentPropertyDefinitions
    expect(others).toEqual([])
    expect(property.type).toBe('INSTANCE_SWAP')
    expect(property.preferredValues?.toSorted()).toEqual(ids(candidates).toSorted())
    expect(figma.stored(slot).componentPropertyReferences).toMatchObject([
      { field: 'INSTANCE_SWAP' }
    ])
  })

  test('shares one property between the variants of a set', () => {
    const { figma, candidates, host } = icons(1)
    const variants = [host('Primary'), host('Secondary')]
    const set = figma.graph.createNode('COMPONENT_SET', figma.currentPageId, { name: 'Button' })
    for (const { component } of variants) figma.graph.reparentNode(component.id, set.id)
    const slots = variants.map(({ slot }) => slot)
    expect(figma.exposeInstanceSwap(slots, candidates, 'Icon').id).toBe(set.id)
    const types = figma.stored(set).componentPropertyDefinitions.map(({ type }) => type)
    expect(types).toContain('INSTANCE_SWAP')
  })

  test('refuses slots and candidates of the wrong type, and slots without a common owner', () => {
    const { figma, candidates, host } = icons(1)
    const [first, second] = [host('A'), host('B')]
    const frame = figma.draw('FRAME', { inside: first.component })
    expect(() => figma.exposeInstanceSwap([frame], candidates)).toThrow()
    expect(() => figma.exposeInstanceSwap([first.slot], [frame])).toThrow()
    expect(() => figma.exposeInstanceSwap([first.slot, second.slot], candidates)).toThrow()
  })
})
