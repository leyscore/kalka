import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import type { FigmaNodeProxy, FigmaSlotNode } from '@kalka/core/figma-api'

import { box, names, Script } from '../helpers/script'

// Defaults, names, read-back values, limits and refusals were recorded by running the same
// scripts against a component in live Figma.

/** Figma's typings only have the slot members on `SlotNode`. */
const isSlot = (node: FigmaNodeProxy): node is FigmaSlotNode => node.type === 'SLOT'

const slotOf = (instance: FigmaNodeProxy | undefined) =>
  expectDefined(instance?.children.find(isSlot), 'slot of the instance')

/** A Card component whose slot holds these layers. */
function card(...content: string[]) {
  const figma = new Script()
  const component = figma.draw('COMPONENT', { name: 'Card' })
  const slot = component.createSlot() as FigmaSlotNode
  for (const name of content) figma.draw('TEXT', { name, inside: slot })
  const [property] = Object.keys(component.componentPropertyDefinitions)
  return { figma, component, slot, property }
}

describe('a slot in a component', () => {
  test('is a 100 px frame bound to a new property, both named Slot', () => {
    const { component, slot, property } = card()
    expect(slot).toMatchObject({ type: 'SLOT', name: 'Slot' })
    expect(box(slot).slice(2)).toEqual([100, 100])
    expect(slot.parent?.id).toBe(component.id)
    expect(property).toStartWith('Slot#')
    expect(component.componentPropertyDefinitions[property]).toMatchObject({
      type: 'SLOT',
      preferredValues: []
    })
    // Figma's typings leave out `slotContentId`, the property that a slot frame is bound to.
    const references: object | null = slot.componentPropertyReferences
    expect(references).toEqual({ slotContentId: property })
    expect(component.createSlot().name).toBe('Slot 2')
  })

  test('keeps its content when reset', () => {
    const { component, slot } = card('Main')
    slot.resetSlot()
    expect(names(slot.children)).toEqual(['Main'])
    expect(Object.keys(component.componentPropertyDefinitions)).toHaveLength(1)
  })

  // Figma returns the copy as a SLOT without references; the typings promise a FrameNode,
  // and Kalka, whose slots are frames bound to a property, returns that frame. Figma
  // also moves the copy to the page, so it reads null references; Kalka's clone stays
  // beside the original, inside the component, where it binds nothing.
  test('is cloned as a plain frame bound to nothing', () => {
    const { component, slot } = card()
    expect(slot.clone()).toMatchObject({ type: 'FRAME', componentPropertyReferences: {} })
    expect(Object.keys(component.componentPropertyDefinitions)).toHaveLength(1)
  })

  test('is made on components only', () => {
    // Only components declare createSlot; a script can still call it on another node.
    const { figma, component } = card()
    expect(() => Reflect.apply(component.createSlot, figma.draw('FRAME'), [])).toThrow(
      'createSlot() can only be called on components'
    )
  })
})

describe('slot settings', () => {
  const UNSET = {
    stretchChildOnInsert: false,
    displayEmptyByDefault: false,
    minChildren: null,
    maxChildren: null,
    allowPreferredValuesOnly: false
  }

  test('are given with a new property, which only a slot takes', () => {
    const component = new Script().draw('COMPONENT')
    const slotSettings = { maxChildren: 1 }
    const key = component.addComponentProperty('Added', 'SLOT', '', {
      description: 'desc',
      slotSettings
    })
    const { description, slotSettings: read } = component.componentPropertyDefinitions[key]
    expect(description).toBe('desc')
    expect(read).toMatchObject({
      minChildren: UNSET.minChildren,
      allowPreferredValuesOnly: UNSET.allowPreferredValuesOnly,
      ...slotSettings
    })
    expect(() => component.addComponentProperty('Label', 'TEXT', 'x', { slotSettings })).toThrow(
      "slotSettings is only supported for 'SLOT' properties"
    )
  })

  test('set limits that an instance reports, and its component does not', () => {
    const { component, slot, property } = card('Default')
    const slotSettings = { minChildren: 2, maxChildren: 3 }
    component.editComponentProperty(property, { slotSettings })
    expect(component.componentPropertyDefinitions[property].slotSettings).toEqual({
      ...UNSET,
      ...slotSettings
    })
    expect(slotOf(component.createInstance()).limitViolations).toEqual(['BELOW_MIN'])
    expect(slot.limitViolations).toEqual([])
  })
})

describe('a slot in an instance', () => {
  test('shows the content of the component, and again once reset', () => {
    const { figma, component } = card('Default')
    const instance = component.createInstance()
    const shown = () => names(slotOf(instance).children)
    expect(shown()).toEqual(['Default'])
    figma.draw('FRAME', { name: 'Inner', inside: slotOf(instance) })
    expect(shown()).toEqual(['Default', 'Inner'])
    slotOf(instance).resetSlot()
    expect(shown()).toEqual(['Default'])
  })

  test('lets its layers be removed, but not itself nor what is outside', () => {
    const { figma, component } = card('Default')
    figma.draw('FRAME', { name: 'Locked', inside: component })
    const instance = component.createInstance()
    const slot = slotOf(instance)
    expect(instance.children).toHaveLength(2)
    for (const fixed of instance.children) {
      expect(() => fixed.remove()).toThrow('in remove: Removing this node is not allowed')
    }
    slot.children[0].remove()
    expect(slot.children).toEqual([])
    expect(Object.keys(instance.componentProperties)).toHaveLength(1)
  })

  test('keeps its content through a swap when the new component nests an instance of that name', () => {
    const { figma, component } = card()
    const holder = (nested: string) => {
      const outer = figma.draw('COMPONENT')
      outer.appendChild(Object.assign(component.createInstance(), { name: nested }))
      return outer
    }
    const instance = holder('Card').createInstance()
    const nestedSlot = () => slotOf(instance.children[0])
    figma.draw('TEXT', { name: 'Filled', inside: nestedSlot() })
    instance.swapComponent(holder('Card'))
    expect(names(nestedSlot().children)).toEqual(['Filled'])
    instance.swapComponent(holder('Other name'))
    expect(names(nestedSlot().children)).toEqual([])
  })
})
