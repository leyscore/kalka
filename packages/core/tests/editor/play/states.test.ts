import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { component, frame, stage, type Drawing } from '#core-tests/helpers/stage'

import { playIslandRoots, resolvePlayState } from '@kalka/core/editor'
import {
  emptyBehaviour,
  findLayerByPath,
  instanceMainComponent,
  layerPath,
  SceneGraph,
  type ComponentPropertyDefinition
} from '@kalka/scene-graph'

type States =
  Parameters<typeof resolvePlayState>[2] extends ReadonlyMap<string, infer State> ? State : never

/** A switch, off or on and hovered only when off, and a card using it off. */
function card() {
  const choice = (name: string, ...options: string[]): ComponentPropertyDefinition => ({
    id: name,
    name,
    type: 'VARIANT',
    defaultValue: options[0],
    variantOptions: options
  })
  const variant = (State: string, Pointer: string) =>
    component(`State=${State}, Pointer=${Pointer}`, {
      componentPropertyValues: { State, Pointer }
    })
  const set: Drawing = {
    type: 'COMPONENT_SET',
    look: {
      name: 'Switch',
      componentPropertyDefinitions: [
        choice('State', 'Off', 'On'),
        choice('Pointer', 'Away', 'Over')
      ]
    },
    inside: [variant('Off', 'Away'), variant('On', 'Away'), variant('Off', 'Over')]
  }
  const { editor, page, id } = stage([
    set,
    frame('Card', {}, frame('Panel', { visible: false })),
    frame('Empty')
  ])
  const { graph } = editor
  editor.setBehaviour(id('Switch'), {
    ...emptyBehaviour('switch'),
    booleans: { value: { propertyId: 'State', on: 'On', off: 'Off' } }
  })
  const off = id('State=Off, Pointer=Away')
  const place = (name?: string) => {
    const instance = expectDefined(graph.createInstance(off, id('Card')))
    if (name) graph.updateNode(instance.id, { name })
    return layerPath(graph, id('Card'), instance.id)
  }
  /** The variant shown at a path of the card, and the name of the layer there. */
  const read = (from: SceneGraph, path: string) => {
    const instance = expectDefined(findLayerByPath(from, id('Card'), path), path)
    return [instanceMainComponent(from, instance)?.name, instance.name]
  }
  return {
    graph,
    page,
    id,
    place,
    read,
    play: (path: string, state: States) =>
      resolvePlayState(graph, id('Card'), new Map([[path, state]]))
  }
}

test('what can be played is a layer of the page with a control in it', () => {
  const { graph, page, id, place } = card()
  expect(playIslandRoots(graph, page)).toEqual([])
  place()
  expect(playIslandRoots(graph, page)).toEqual([id('Card')])
})

describe('playing', () => {
  // A new instance has the name of its variant, which must not change where it is found.
  test.each(['Wifi', undefined])('an instance named %p turns on and off, in a copy', (name) => {
    const { graph, place, read, play } = card()
    const path = place(name)
    const designed = read(graph, path)
    expect(designed[0]).toBe('State=Off, Pointer=Away')
    const turned = ['On', 'Off'].map((State) => read(play(path, { variants: { State } }), path))
    expect(turned).toEqual([
      ['State=On, Pointer=Away', designed[1]],
      ['State=Off, Pointer=Away', designed[1]]
    ])
    expect(read(graph, path)).toEqual(designed)
  })

  test('a state that is only preferred is shown where the set draws it', () => {
    const { place, read, play } = card()
    const path = place('Wifi')
    const over = (State: string) =>
      read(play(path, { variants: { State }, prefer: { Pointer: 'Over' } }), path)[0]
    expect([over('Off'), over('On')]).toEqual(['State=Off, Pointer=Over', 'State=On, Pointer=Away'])
  })

  test('shows a layer the design hides, such as a closed panel', () => {
    const { graph, id, place, play } = card()
    const played = play(place('Wifi'), { reveal: ['Panel'] })
    const visible = [played, graph].map((each) => each.getNode(id('Panel'))?.visible)
    expect(visible).toEqual([true, false])
  })
})

test('another document is played from the start', () => {
  const { editor } = stage([])
  editor.startPlay()
  editor.resetPlay()
  editor.replaceGraph(new SceneGraph())
  expect(editor.state.play).toEqual({ revision: 2, present: null })
})
