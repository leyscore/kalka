import { describe, expect, test } from 'bun:test'

import { component, doAndUndo, frame, oval, stage, words, box } from '#core-tests/helpers/stage'

import type { ComponentPropertyDefinition, ComponentPropertyReference } from '@kalka/scene-graph'

const property = (
  id: string,
  type: ComponentPropertyDefinition['type'],
  defaultValue: string
): ComponentPropertyDefinition => ({ id, name: id, type, defaultValue })
const shows = (propertyId: string, field: ComponentPropertyReference['field']) => ({
  componentPropertyReferences: [{ propertyId, field }]
})

/**
 * A card with a property for its title, for whether its badge and dot are seen, and for its icon,
 * and an instance of it.
 */
function card() {
  const drawn = stage([
    component('Star', {}, box('Star shape')),
    component('Moon', {}, oval('Moon shape')),
    component(
      'Card',
      {},
      words('Title', { text: 'Hello', ...shows('title', 'TEXT') }),
      frame('Badge', shows('marked', 'VISIBLE')),
      frame('Dot', shows('marked', 'VISIBLE'))
    )
  ])
  const { editor, id, place } = drawn
  const { graph } = editor
  graph.updateNode(id('Card'), {
    componentPropertyDefinitions: [
      property('title', 'TEXT', 'Hello'),
      property('marked', 'BOOLEAN', 'true'),
      property('icon', 'INSTANCE_SWAP', id('Star'))
    ]
  })
  graph.updateNode(place('Star', 'Icon', 'Card').id, shows('icon', 'INSTANCE_SWAP'))
  const placed = place('Card', 'Placed')

  const inside = () => graph.getChildren(placed.id)
  const part = (name: string) => {
    const found = inside().find((layer) => layer.name === name)
    if (!found) throw new Error(`the card shows no ${name}`)
    return found
  }
  return {
    ...drawn,
    placed: placed.id,
    part,
    set: (propertyId: string, value: string) =>
      editor.setInstanceComponentProperty(placed.id, propertyId, value),
    given: () => graph.getNode(placed.id)?.componentPropertyAssignments ?? {},
    /** The title, whether the badge and the dot are seen, and what is drawn as the icon. */
    look: () => [
      part('Title').text,
      part('Badge').visible,
      part('Dot').visible,
      ...inside()
        .filter(({ type }) => type === 'INSTANCE')
        .flatMap(({ childIds }) => childIds.map((each) => graph.getNode(each)?.name))
    ]
  }
}

describe('setting a property of an instance', () => {
  type Look = [title: string, badge: boolean, dot: boolean, icon: string]
  const cases: [string, string, Look][] = [
    ['title', 'Bye', ['Bye', true, true, 'Star shape']],
    ['marked', 'false', ['Hello', false, false, 'Star shape']],
    ['icon', 'Moon', ['Hello', true, true, 'Moon shape']]
  ]
  test.each(cases)('%s to %s changes the layers it drives, both ways', (name, to, expected) => {
    const { editor, id, set, look, given } = card()
    const value = name === 'icon' ? id(to) : to
    expect(doAndUndo(editor, look, () => set(name, value))).toEqual(expected)
    expect(given()).toEqual({ [name]: value })
  })

  test('swaps back and forth through its history', () => {
    const { editor, id, set, look } = card()
    set('icon', id('Moon'))
    set('icon', id('Star'))
    const seen = (['undoAction', 'undoAction', 'redoAction', 'undoAction'] as const).map((go) => {
      editor[go]()
      return look().at(-1)
    })
    expect(seen).toEqual(['Moon shape', 'Star shape', 'Moon shape', 'Star shape'])
  })

  test('holds when the component is edited', () => {
    const { editor, id, set, look } = card()
    set('title', 'Bye')
    set('marked', 'false')
    set('icon', id('Moon'))
    const before = look()
    editor.graph.updateNode(id('Title'), { text: 'Good morning' })
    editor.graph.syncInstances(id('Card'))
    expect(look()).toEqual(before)
    expect(before).toEqual(['Bye', false, false, 'Moon shape'])
  })

  test('holds when the instance becomes another variant, and after undo', () => {
    const { editor, page } = stage([])
    const { graph } = editor
    const set = graph.createNode('COMPONENT_SET', page, {
      componentPropertyDefinitions: [
        property('State', 'VARIANT', 'Rest'),
        property('label', 'TEXT', '')
      ]
    })
    const [rest, busy] = ['Rest', 'Busy'].map((State) => {
      const variant = graph.createNode('COMPONENT', set.id, {
        name: `State=${State}`,
        componentPropertyValues: { State }
      })
      graph.createNode('TEXT', variant.id, { text: State, ...shows('label', 'TEXT') })
      return variant.id
    })
    const placed = graph.createInstance(rest, page)?.id ?? ''
    const look = () => [
      graph.getNode(placed)?.componentId,
      graph.getChildren(placed).map(({ text }) => text)
    ]
    editor.setInstanceComponentProperty(placed, 'label', 'Send')
    expect(look()).toEqual([rest, ['Send']])
    const swap = () => editor.setInstanceComponentProperty(placed, 'State', 'Busy')
    expect(doAndUndo(editor, look, swap)).toEqual([busy, ['Send']])
  })
})

// As in Figma: the layer is not hidden on its own, the property is turned off.
describe('hiding a layer that a property shows', () => {
  type Card = ReturnType<typeof card>
  const ways: [string, (on: Card) => void][] = [
    [
      'by its field',
      ({ editor, part }) => editor.updateNodeWithUndo(part('Badge').id, { visible: false }, 'Hide')
    ],
    ['in the layers panel', ({ editor, part }) => editor.toggleNodeVisibility(part('Badge').id)],
    [
      'with all the property shows',
      ({ editor, part }) => {
        editor.select([part('Badge').id, part('Dot').id])
        editor.toggleVisibility()
      }
    ]
  ]
  test.each(ways)('%s turns the property off, for every layer it shows', (_, hide) => {
    const on = card()
    const look = () => ({ seen: on.look().slice(1, 3), given: on.given() })
    const hidden = doAndUndo(on.editor, look, () => hide(on))
    expect(hidden).toEqual({ seen: [false, false], given: { marked: 'false' } })
  })

  test('and showing one that got out of step turns it on', () => {
    const { editor, part, given, look } = card()
    const show = (visible: boolean) =>
      editor.updateNodeWithUndo(part('Badge').id, { visible }, 'Visibility')
    show(false)
    editor.updateNode(part('Badge').id, { visible: true })
    show(true)
    expect(given()).toEqual({ marked: 'true' })
    expect(look().slice(1, 3)).toEqual([true, true])
  })
})
