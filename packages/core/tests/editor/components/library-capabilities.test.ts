import { describe, expect, test } from 'bun:test'

import { component, stage, words } from '#core-tests/helpers/stage'

import {
  assertNodeEditable,
  getNodeEditCapability,
  ReadOnlyLibraryDefinitionError
} from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { updateNode } from '@kalka/core/tools/modify'

/** A button from a library, which holds an icon, and an instance of it. */
function library() {
  const librarySource = {
    identity: { libraryId: 'kit', assetKey: 'button', revisionId: 'r1' },
    sourceNodeId: 'source',
    readOnly: true
  }
  const drawn = stage([
    component('Star'),
    component('Moon'),
    component('Button', { librarySource }, words('Label', { text: 'Send' }))
  ])
  drawn.place('Star', 'Icon', 'Button')
  drawn.place('Button', 'Placed')
  const { graph } = drawn.editor
  const figma = new FigmaAPI(graph)
  return { ...drawn, graph, figma, as: (name: string) => figma.wrapNode(drawn.id(name)) }
}
type Library = ReturnType<typeof library>

describe('a component from a library', () => {
  test('cannot be edited, nor what it holds, and its instances can', () => {
    const { graph, id } = library()
    const locked = {
      editable: false,
      reason: 'library-definition',
      libraryId: 'kit',
      assetKey: 'button'
    }
    for (const name of ['Button', 'Label', 'Icon']) {
      expect(getNodeEditCapability(graph, id(name))).toEqual(locked as never)
      expect(() => assertNodeEditable(graph, id(name))).toThrow(ReadOnlyLibraryDefinitionError)
    }
    for (const name of ['Placed', 'Star']) {
      expect(getNodeEditCapability(graph, id(name))).toEqual({ editable: true })
      expect(() => assertNodeEditable(graph, id(name))).not.toThrow()
    }
  })

  const edits: [string, (on: Library) => unknown][] = [
    ['renamed', ({ as }) => Object.assign(as('Button'), { name: 'Mine' })],
    ['faded', ({ as }) => Object.assign(as('Button'), { opacity: 0.5 })],
    ['removed', ({ as }) => as('Button').remove()],
    [
      'edited by an agent',
      ({ figma, id }) => updateNode.execute(figma, { id: id('Button'), opacity: 0.5 })
    ],
    ['taken apart where it uses another', ({ as }) => as('Icon').detachInstance()],
    ['given another icon', ({ as }) => as('Icon').swapComponent(as('Moon'))]
  ]
  test.each(edits)('is not %s by a plugin or an agent', (_, edit) => {
    const on = library()
    const before = structuredClone(on.graph.copyNodeMap())
    expect(() => edit(on)).toThrow(ReadOnlyLibraryDefinitionError)
    expect(on.graph.copyNodeMap()).toEqual(before)
  })

  test('leaves plugins free to change its instances', () => {
    const { as, layer } = library()
    as('Placed').opacity = 0.5
    expect(layer('Placed').opacity).toBe(0.5)
    expect(layer('Button').opacity).toBe(1)
  })
})
