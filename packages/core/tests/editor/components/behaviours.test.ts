import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { at, box, component, doAndUndo, stage, words } from '#core-tests/helpers/stage'
import { groupBy } from 'es-toolkit'

import {
  emptyBehaviour,
  missingBindings,
  readBehaviour,
  type BehaviourKind,
  type ComponentPropertyReference,
  type SceneNode
} from '@kalka/scene-graph'

/** A main component with nothing but a shape, or these layers too, that acts as a control. */
function control(kind: BehaviourKind, ...more: ReturnType<typeof words>[]) {
  const drawn = stage([
    component('Control', at(30, 40, 220, 120), box('Box', at(0, 0, 220, 120)), ...more)
  ])
  const { editor, layer } = drawn
  const { graph } = editor
  editor.setBehaviour(drawn.id('Control'), emptyBehaviour(kind))
  /** What the properties are defined on: the component, or the set it is a variant of. */
  const owner = () => {
    const main = layer('Control')
    const parent = expectDefined(graph.getNode(main.parentId ?? ''), 'the parent')
    return parent.type === 'COMPONENT_SET' ? parent : main
  }
  const variants = () => (owner().type === 'COMPONENT_SET' ? graph.getChildren(owner().id) : [])
  return {
    ...drawn,
    graph,
    owner,
    variants,
    behaviour: () => readBehaviour(owner()),
    look: () => ({
      stack: drawn.stack(),
      behaviours: [layer('Control'), owner()].map(readBehaviour),
      properties: owner().componentPropertyDefinitions
    })
  }
}

const linkedTo = (
  propertyId: string,
  field: ComponentPropertyReference['field']
): ComponentPropertyReference[] => [{ propertyId, field }]

test('a behaviour is added, edited and removed, each a step', () => {
  const { editor, id, behaviour } = control('switch')
  const bare = emptyBehaviour('switch')
  const withThumb = { ...bare, parts: { thumb: 'some slot' } }
  const steps = [[behaviour(), editor.undo.undoLabel]]
  for (const next of [withThumb, null]) {
    editor.setBehaviour(id('Control'), next)
    steps.push([behaviour(), editor.undo.undoLabel])
  }
  expect(steps).toEqual([
    [bare, 'Add behaviour'],
    [withThumb, 'Edit behaviour'],
    [null, 'Remove behaviour']
  ])
  const undone = steps.map(() => {
    editor.undoAction()
    return behaviour()
  })
  expect(undone).toEqual([withThumb, bare, null])
})

describe('a text the control has no layer for', () => {
  test('is a new layer inside its edges, with its property, in one step', () => {
    const { editor, id, look, layer, graph, behaviour, owner } = control('textarea')
    let property = ''
    const { properties, stack } = doAndUndo(editor, look, () => {
      property = editor.addBehaviourText(id('Control'), 'value', 'Text') ?? ''
    })
    expect(properties).toEqual([{ id: property, name: 'Text', type: 'TEXT', defaultValue: 'Text' }])
    expect(stack).toEqual([['Control', ['Box', 'Text']]])
    const text = expectDefined(graph.getChildren(id('Control')).at(-1), 'the new layer')
    expect(text).toMatchObject({ type: 'TEXT', text: 'Text', x: 12, y: 12, width: 196 })
    expect(text.componentPropertyReferences).toEqual(linkedTo(property, 'TEXT'))
    const now = expectDefined(behaviour(), 'the behaviour')
    expect(now.texts).toEqual({ value: { propertyId: property } })
    expect(missingBindings(graph, owner(), now)).toEqual([])
    expect(layer('Control').name).toBe('Control')
  })

  test('is the text it was drawn with, if no property shows that yet', () => {
    const { editor, id, layer, stack } = control('textField', words('Label', { text: 'Email' }))
    const add = () => editor.addBehaviourText(id('Control'), 'value', 'Text')
    const property = expectDefined(add(), 'the property')
    expect(stack()).toEqual([['Control', ['Box', 'Label']]])
    expect(layer('Label').componentPropertyReferences).toEqual(linkedTo(property, 'TEXT'))
    expect(layer('Control').componentPropertyDefinitions[0].defaultValue).toBe('Email')
    editor.addBehaviourText(id('Control'), 'placeholder', 'Hint')
    expect(stack()).toEqual([['Control', ['Box', 'Label', 'Hint']]])
  })
})

describe('a part the control has no slot for', () => {
  const slotOf = (of: SceneNode, name: string, on: ReturnType<typeof control>) =>
    on.graph.getChildren(of.id).find((each) => each.name === name)?.componentPropertyReferences

  test('is a new frame, in one step', () => {
    const on = control('slider')
    const { editor, id, layer, look, behaviour } = on
    const { stack } = doAndUndo(editor, look, () =>
      editor.addBehaviourPart(id('Control'), 'track', 'Track')
    )
    expect(stack).toEqual([['Control', ['Box', 'Track']]])
    const property = expectDefined(behaviour()?.parts.track, 'the slot')
    expect(slotOf(layer('Control'), 'Track', on)).toEqual(linkedTo(property, 'SLOT_CONTENT'))
  })

  test('is one slot for all the variants', () => {
    const on = control('slider')
    on.editor.addBehaviourStates(on.id('Control'))
    const property = on.editor.addBehaviourPart(on.owner().id, 'thumb', 'Thumb') ?? ''
    expect(on.behaviour()?.parts).toEqual({ thumb: property })
    expect(on.variants().map((variant) => slotOf(variant, 'Thumb', on))).toEqual(
      Array.from({ length: 5 }, () => linkedTo(property, 'SLOT_CONTENT'))
    )
  })
})

describe('a control that has to look different as it is used', () => {
  const values = (variants: SceneNode[], property: string) =>
    variants.map(({ componentPropertyValues }) => componentPropertyValues[property])

  test('gets a variant for on and one for off, in a set that takes its behaviour', () => {
    const { editor, id, look, variants, behaviour, layer, selected } = control('switch')
    let property = ''
    doAndUndo(editor, look, () => {
      property = editor.addBehaviourVariant(id('Control'), 'value', 'On') ?? ''
    })
    expect(values(variants(), 'On')).toEqual(['Off', 'On'])
    expect(behaviour()?.booleans).toEqual({
      value: { propertyId: property, on: 'On', off: 'Off' }
    })
    expect(readBehaviour(layer('Control'))).toBeNull()
    expect(selected()).toHaveLength(1)
  })

  test('gets a variant for each state, side by side, and keeps its parts', () => {
    const { editor, id, look, variants, behaviour, owner } = control('slider')
    const track = editor.addBehaviourPart(id('Control'), 'track', 'Track') ?? ''
    let property = ''
    doAndUndo(editor, look, () => {
      property = editor.addBehaviourStates(id('Control')) ?? ''
    })
    const names = ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled']
    expect(values(variants(), 'State')).toEqual(names)
    const [rest, hover, pressed, focus, disabled] = names
    expect(behaviour()).toMatchObject({
      parts: { track },
      states: { propertyId: property, rest, hover, pressed, focus, disabled }
    })
    const [first, ...others] = variants()
    let { x } = first
    for (const variant of others) {
      expect(variant).toMatchObject({ y: first.y, width: 220 })
      expect(variant.x).toBeGreaterThanOrEqual(x + 220)
      x = variant.x
    }
    expect(owner().width).toBe(x + 220 + first.x)
  })

  test('in a set already, gets a row of states for each variant, under a name still free', () => {
    const { editor, id, owner, variants } = control('switch')
    editor.addBehaviourVariant(id('Control'), 'value', 'State')
    const set = owner().id
    editor.addBehaviourStates(set)
    expect(owner().id).toBe(set)
    expect(owner().componentPropertyDefinitions.map(({ name }) => name)).toEqual([
      'State',
      'Interaction'
    ])
    const rows = groupBy(variants(), ({ y }) => y)
    expect(Object.values(rows).map((row) => values(row, 'State'))).toEqual([
      Array.from({ length: 5 }, () => 'Off'),
      Array.from({ length: 5 }, () => 'On')
    ])
    const [upper, lower] = Object.keys(rows).map(Number)
    expect(lower).toBeGreaterThanOrEqual(upper + 120)
    expect(owner().height).toBe(lower + 120 + upper)
  })
})
