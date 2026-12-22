import { describe, expect, test } from 'bun:test'

import { PROPERTY_CASES, subjectOf } from '#core-tests/helpers/property-cases'
import { pick } from 'es-toolkit'

import { renderJSX } from '@kalka/core/design-jsx'
import { sceneNodeToJSX } from '@kalka/design-jsx'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** Draws JSX, on the first page unless told otherwise. */
async function draw(graph: SceneGraph, jsx: string, parentId?: string): Promise<SceneNode> {
  const [{ id }] = await renderJSX(graph, jsx, parentId === undefined ? {} : { parentId })
  const node = graph.getNode(id)
  if (!node) throw new Error(`Nothing was drawn for ${jsx}`)
  return node
}

// Words that mean something else in JSX. The first would give the frame another width.
const WORDS = {
  'a quote and an attribute': 'a" w={999} x="',
  'an entity': 'Fish &amp; chips',
  'a backslash': 'Back\\slash',
  'two lines': 'Line one\nLine two',
  'a tab': 'Tab\there',
  'braces and tags': 'Curly {braces} and <tags>',
  'spaces around': '  padded  ',
  'nothing special': 'Plain name'
}

describe.each(Object.entries(WORDS))('with %s', (_what, words) => {
  test('a layer has the same name once exported and drawn', async () => {
    const graph = new SceneGraph()
    const { id } = graph.createNode('FRAME', graph.getPages()[0].id, { width: 10, name: words })
    const drawn = await draw(graph, sceneNodeToJSX(id, graph))
    expect(drawn).toMatchObject({ name: words, width: 10 })
  })

  test('a text says the same once exported and drawn', async () => {
    const graph = new SceneGraph()
    const { id } = graph.createNode('TEXT', graph.getPages()[0].id, { text: words })
    const drawn = await draw(graph, sceneNodeToJSX(id, graph))
    expect(drawn.text).toBe(words)
  })
})

test('the most a frame can be wide does not make it that wide', async () => {
  const graph = new SceneGraph()
  const free = await draw(graph, '<Frame h={10} />')
  const limited = await draw(graph, '<Frame h={10} maxW={400} />')
  expect(limited).toMatchObject({ maxWidth: 400, width: free.width })
})

describe('a layer with', () => {
  test.each(PROPERTY_CASES.map((drawing) => [drawing.name, drawing] as const))(
    '%s is the same once exported and drawn',
    async (_name, drawing) => {
      const graph = new SceneGraph()
      const original = drawing.draw(graph, graph.getPages()[0].id).id
      const jsx = sceneNodeToJSX(original, graph)

      const copy = (await draw(graph, jsx, graph.addPage('Copy').id)).id

      const shown = (id: string) => pick(subjectOf(graph, id), drawing.fields)
      expect(shown(copy)).toEqual(shown(original))
      // Nor did the export leave out something it would write for the copy.
      expect(sceneNodeToJSX(copy, graph)).toBe(jsx)
    }
  )
})
