import { describe, expect, test } from 'bun:test'

import {
  claimSlotContent,
  clearSlotContent,
  ownsSlotContent,
  resetSlotContent,
  slotScope
} from '@kalka/scene-graph'

import { assigns, defines, drivenBy } from '../helpers/properties'
import { component, frame, stage, text, variants } from '../helpers/stage'

/** A variant with a slot, whose property is `<variant>:slot`, and a text in it by default. */
function variant(name: string, slotName = 'Content') {
  const id = `${name}:slot`
  const slot = frame(slotName, drivenBy(id, 'SLOT_CONTENT'), text('Default'))
  return component(name, defines([id, 'SLOT', '', { name: slotName }]), slot)
}

/** An instance of the small panel, and what is in its slot. */
function panel() {
  const s = stage(
    variants('Panel', {}, variant('Small'), variant('Large'), variant('Other', 'Body'))
  )
  const instance = s.instance('Small')
  const content = () => s.inside(instance.childIds[0])
  const slot = s.within(instance, 'Content')
  return {
    s,
    instance,
    slot,
    content,
    /** Puts a layer of its own in the slot in place of the default. */
    fill: () => {
      s.graph.deleteNode(slot.childIds[0])
      s.draw(slot.id, text('Mine'))
      s.graph.updateNode(instance.id, assigns({ 'Small:slot': '' }))
    },
    renameDefault: () => {
      s.graph.updateNode(s.id('Default'), { name: 'Renamed' })
      s.graph.syncInstances(s.id('Small'))
    }
  }
}

describe('what an instance put in a slot', () => {
  test('stays when its component changes, which other instances follow', () => {
    const { s, content, fill, renameDefault } = panel()
    const other = s.instance('Small')
    fill()
    renameDefault()
    expect(content()).toEqual(['Mine'])
    expect(s.inside(other.childIds[0])).toEqual(['Renamed'])
  })

  test('goes to the slot with the same name in another variant', () => {
    const { s, instance, content, fill } = panel()
    fill()
    s.graph.swapInstanceComponent(instance.id, s.id('Large'))
    expect(content()).toEqual(['Mine'])
    expect(instance).toMatchObject(assigns({ 'Large:slot': '' }))
  })

  test('is deleted if the other variant has no such slot', () => {
    const { s, instance, content, fill } = panel()
    fill()
    expect(content()).toEqual(['Mine'])
    s.graph.swapInstanceComponent(instance.id, s.id('Other'))
    expect(content()).toEqual(['Default'])
    expect(instance.componentPropertyAssignments).toEqual({})
    expect(() => s.layer('Mine')).toThrow()
  })
})

describe('the slot that a layer is in', () => {
  function slotAt({ s }: ReturnType<typeof panel>, id: string) {
    const scope = slotScope(s.graph, id)
    if (scope.kind !== 'slot') throw new Error(`The layer is ${scope.kind}`)
    return scope
  }

  test('is that of an instance, whose other layers are locked', () => {
    const made = panel()
    const { s, instance, slot } = made
    s.draw(slot.id, frame('Added'))
    const kind = (id: string) => slotScope(s.graph, id).kind
    expect([s.page, s.id('Content'), instance.id].map(kind)).toEqual(['free', 'free', 'locked'])
    for (const id of [slot.id, s.within(slot, 'Added').id])
      expect(slotAt(made, id).frame.id).toBe(slot.id)
  })

  test('can be claimed as it is, and no longer follows the component', () => {
    const made = panel()
    const { s, instance, slot, content, renameDefault } = made
    const copy = s.within(slot, 'Default')
    expect(copy.componentId).toBe(s.id('Default'))

    claimSlotContent(s.graph, slotAt(made, slot.id))
    expect(ownsSlotContent(s.graph, slot)).toBe(true)
    expect(copy.componentId).toBeNull()
    expect(instance).toMatchObject(assigns({ 'Small:slot': '' }))
    renameDefault()
    expect(content()).toEqual(['Default'])
  })

  test('can be emptied, and then follow the component again', () => {
    const made = panel()
    const { s, instance, slot, content } = made
    clearSlotContent(s.graph, slotAt(made, slot.id))
    expect(content()).toEqual([])
    expect(ownsSlotContent(s.graph, slot)).toBe(true)

    resetSlotContent(s.graph, slotAt(made, slot.id))
    expect(content()).toEqual(['Default'])
    expect(s.within(slot, 'Default').componentId).toBe(s.id('Default'))
    expect(instance.componentPropertyAssignments).toEqual({})
  })
})
