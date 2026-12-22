import { describe, expect, test } from 'bun:test'

import type { SceneNode } from '@kalka/scene-graph'

import { documentAssets, sharedAsset, shelveAssets } from '@/app/editor/assets/catalog'
import { createEditorStore } from '@/app/editor/session/create'

function setup() {
  const editor = createEditorStore()
  const page = editor.state.currentPageId
  const unplaced = { id: page, name: 'Page' }
  return { editor, page, list: () => documentAssets(editor, unplaced) }
}

const BUTTON: Partial<SceneNode> = {
  name: 'Button',
  componentPropertyDefinitions: [
    { id: 'type', name: 'Type', type: 'VARIANT', defaultValue: 'Primary' }
  ]
}

describe('the components of a document', () => {
  test('a set stands for its variants, with its default one to insert', () => {
    const { editor, page, list } = setup()
    const set = editor.graph.createNode('COMPONENT_SET', page, BUTTON)
    const variant = (Type: string) =>
      editor.graph.createNode('COMPONENT', set.id, {
        name: `Type=${Type}`,
        componentPropertyValues: { Type }
      })
    const variants = [variant('Primary'), variant('Ghost')]
    editor.graph.createNode('COMPONENT', page, { name: '.Avatar' })

    const [avatar, button] = list()
    expect(avatar).toMatchObject({ name: '.Avatar', type: 'COMPONENT', hidden: true })
    expect(avatar.componentId).toBe(avatar.id)
    expect(button).toMatchObject({ id: set.id, type: 'COMPONENT_SET', hidden: false })
    expect(variants.map(({ id }) => id)).toContain(button.componentId ?? '')
    expect(button.variants).toEqual({
      count: 2,
      properties: [{ name: 'Type', values: ['Ghost', 'Primary'] }],
      conflicting: false
    })
  })

  test('two variants of the same values are reported', () => {
    const { editor, page, list } = setup()
    const set = editor.graph.createNode('COMPONENT_SET', page, BUTTON)
    for (const name of ['Type=A', 'Type=A copy']) {
      editor.graph.createNode('COMPONENT', set.id, {
        name,
        componentPropertyValues: { Type: 'A' }
      })
    }
    expect(list()[0].variants.conflicting).toBe(true)
  })

  test('what a library brought in is left to the library', () => {
    const { editor, page, list } = setup()
    const own = editor.graph.createNode('COMPONENT', page, { name: 'Own' })
    editor.graph.createNode('COMPONENT', page, {
      name: 'Borrowed',
      librarySource: {
        identity: { libraryId: 'kit', revisionId: '1', assetKey: 'key' },
        sourceNodeId: null,
        readOnly: true
      }
    })
    expect(list().map(({ id }) => id)).toEqual([own.id])
  })
})

describe('the shelves', () => {
  const entry = (libraryName: string, name: string) =>
    sharedAsset({
      libraryId: libraryName.toLowerCase(),
      libraryName,
      revisionId: '1',
      asset: { key: name, name, type: 'COMPONENT', sourceNodeId: name, description: '' },
      link: null
    } as Parameters<typeof sharedAsset>[0])
  const assets = [entry('Web', 'Card'), entry('Icons', 'Arrow'), entry('Web', 'Avatar')]

  test('go by name, and keep the order of their assets', () => {
    const shelves = shelveAssets(assets, '')
    expect(shelves.map(({ name }) => name)).toEqual(['Icons', 'Web'])
    expect(shelves[1].assets.map(({ name }) => name)).toEqual(['Card', 'Avatar'])
  })

  test('a search looks at names only, whatever their case, and drops empty shelves', () => {
    expect(shelveAssets(assets, ' CARD ').map(({ name }) => name)).toEqual(['Web'])
    expect(shelveAssets(assets, 'web')).toEqual([])
  })
})

describe('the link of a library component', () => {
  const linked = (uri: string, libraryId = 'web') =>
    sharedAsset({
      libraryId,
      libraryName: 'Web',
      revisionId: '1',
      asset: { key: 'card', name: 'Card', type: 'COMPONENT', sourceNodeId: '1', description: '' },
      link: { uri, displayName: 'Cult UI' }
    } as Parameters<typeof sharedAsset>[0])

  test("names the work it was made from in Kalka's own library", () => {
    const { link, madeFrom } = linked('https://example.com/card', 'kalka-fresh')
    expect(link?.uri).toBe('https://example.com/card')
    expect(madeFrom).toBe('Cult UI')
  })

  test('is its documentation in any other, whatever its name', () => {
    expect(linked('https://example.com/card')).toMatchObject({
      link: { uri: 'https://example.com/card' },
      madeFrom: null
    })
  })

  test('is dropped when it is no address of the web', () => {
    expect(linked('data:text/html,hello').link).toBeNull()
    expect(linked('file:///etc/hosts').link).toBeNull()
  })
})
