import { describe, expect, test } from 'bun:test'

import {
  applyComponentPropertyValue,
  componentPropertyDefinitions,
  componentPropertyOwners,
  findComponentPropertyTargets,
  getInstanceOverride,
  removeComponentProperty,
  resolveComponentPropertyValue,
  type SceneNode
} from '@kalka/scene-graph'

import { assigns, defines, drivenBy } from '../helpers/properties'
import { component, frame, stage, type Stage, text, use, variants } from '../helpers/stage'

const names = (nodes: SceneNode[]) => nodes.map(({ name }) => name)

/** Sets a property of an instance, as its panel does. */
function assign({ graph }: Stage, instance: SceneNode, id: string, value: string) {
  const property = componentPropertyDefinitions(graph, instance).find((each) => each.id === id)
  if (!property) throw new Error(`The instance has no ${id}`)
  return applyComponentPropertyValue(graph, instance.id, property, value)
}

/** A button with an icon that can be swapped, and in it a label and a dot. */
function iconButton() {
  const s = stage(component('Icon'), component('Other icon'), component('Button', {}, use('Icon')))
  const slot = s.within(s.layer('Button'), 'Icon')
  s.graph.updateNode(slot.id, drivenBy('icon', 'INSTANCE_SWAP'))
  s.draw(
    slot.id,
    text('Label', { text: '', ...drivenBy('label', 'TEXT') }),
    frame('Dot', drivenBy('dot', 'VISIBLE'))
  )
  s.graph.updateNode(
    s.id('Button'),
    defines(
      ['icon', 'INSTANCE_SWAP', s.id('Icon')],
      ['label', 'TEXT', ''],
      ['dot', 'BOOLEAN', 'true']
    )
  )
  return { s, slot, instance: s.instance('Button') }
}

describe('the properties of an instance', () => {
  test('are those of its component, and of the set that it is in', () => {
    const s = stage(
      variants('Button', defines(['state', 'VARIANT', 'Default']), component('Default'))
    )
    const instance = s.instance('Default')
    expect(names(componentPropertyOwners(s.graph, instance))).toEqual(['Button', 'Default'])
    expect(componentPropertyDefinitions(s.graph, instance)).toMatchObject([{ id: 'state' }])
  })

  test('set the text, the visibility and the instance that they are for', () => {
    const { s, instance } = iconButton()
    const target = (id: string) => findComponentPropertyTargets(s.graph, instance, id)[0]?.node
    assign(s, instance, 'label', 'Save')
    expect(target('label')?.text).toBe('Save')
    assign(s, instance, 'dot', 'false')
    expect(target('dot')?.visible).toBe(false)

    const other = s.id('Other icon')
    expect(assign(s, instance, 'icon', other)?.id).toBe(other)
    const swapped = target('icon')
    expect(swapped).toMatchObject({ type: 'INSTANCE', componentId: other })
    const { componentPropertyAssignments, instanceOverrides } = instance
    expect(componentPropertyAssignments.icon).toBe(other)
    expect(
      getInstanceOverride(instanceOverrides, instance.id, swapped?.id ?? '', 'componentId')
    ).toBeDefined()
  })

  test('that choose a variant are not set this way', () => {
    const s = stage(component('Button', defines(['state', 'VARIANT', 'Default'])))
    const instance = s.instance('Button')
    expect(assign(s, instance, 'state', 'Hover')).toBeNull()
    expect(instance.componentPropertyAssignments).toEqual({})
  })

  test('are those of the component it shows if it is inside another instance', () => {
    const s = stage(
      component(
        'Button',
        defines(['label', 'TEXT', 'OK']),
        text('Label', { text: 'OK', ...drivenBy('label', 'TEXT') })
      ),
      component('Toolbar', {}, use('Button'))
    )
    const nested = s.within(s.instance('Toolbar'), 'Button')
    expect(names(componentPropertyOwners(s.graph, nested))).toEqual(['Button'])
    expect(componentPropertyDefinitions(s.graph, nested)).toMatchObject([{ id: 'label' }])
    assign(s, nested, 'label', 'Save')
    expect(s.within(nested, 'Label').text).toBe('Save')
  })
})

test('a component to swap in is named by its id, a key, or the set whose first it is', () => {
  const s = stage(
    variants('Icons', {}, component('First'), component('Second')),
    component('Keyed', { componentKey: 'key' }),
    component('From a library', { sourceLibraryKey: 'library-key' })
  )
  const named = (value: string) => resolveComponentPropertyValue(s.graph, value)?.name
  expect(named(s.id('Keyed'))).toBe('Keyed')
  expect(named('key')).toBe('Keyed')
  expect(named('library-key')).toBe('From a library')
  expect(named(s.id('Icons'))).toBe('First')
})

test('a removed property is gone from the component, its layers and its instances', () => {
  const { s, slot, instance } = iconButton()
  s.graph.updateNode(instance.id, assigns({ icon: s.id('Icon') }))
  const button = s.layer('Button')

  expect(removeComponentProperty(s.graph, button.id, 'icon')).toBe(true)
  expect(button.componentPropertyDefinitions).toMatchObject([{ id: 'label' }, { id: 'dot' }])
  expect(slot.componentPropertyReferences).toEqual([])
  expect(instance.componentPropertyAssignments).toEqual({})
})

test('two copies of one layer can be read, but not set, as a change could go to the wrong one', () => {
  const s = stage(component('Button', {}, text('Label', drivenBy('label', 'TEXT'))))
  s.graph.updateNode(s.id('Button'), defines(['label', 'TEXT', '']))
  const instance = s.instance('Button')
  const { componentId } = s.within(instance, 'Label')
  s.draw(instance.id, text('Label', { componentId }))
  const find = (strict: boolean) =>
    findComponentPropertyTargets(s.graph, instance, 'label', { strict })
  expect(find(false).map(({ field }) => field)).toEqual(['TEXT'])
  expect(() => find(true)).toThrow('Ambiguous')
})
