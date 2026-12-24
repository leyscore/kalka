import { describe, expect, test } from 'bun:test'

import { firstPageId } from '#core-tests/helpers/scene'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { collectGraphFontRequirements } from '#core/text/requirements'

const lato = { fontFamily: 'Lato', fontWeight: 400 }

function page() {
  const graph = new SceneGraph()
  const parent = graph.createNode('FRAME', firstPageId(graph))
  const text = (props: Partial<SceneNode>, parentId = parent.id) =>
    graph.createNode('TEXT', parentId, { ...lato, text: 'Label', ...props })
  return { graph, parent, text }
}

describe('the faces the text under some layers names', () => {
  test('are found at any depth, each once', () => {
    const { graph, parent, text } = page()
    const inner = graph.createNode('GROUP', parent.id)
    text({})
    text({ text: 'Again' }, inner.id)
    text({ fontWeight: 600, italic: true }, inner.id)
    text({ fontFamily: 'Poppins', fontWeight: 700 })
    graph.createNode('RECTANGLE', inner.id)
    expect(collectGraphFontRequirements(graph, [parent.id, 'gone']).faces.toSorted()).toEqual([
      ['Lato', 'Regular'],
      ['Lato', 'SemiBold Italic'],
      ['Poppins', 'Bold']
    ])
  })

  test('are those of its runs too, which take what they do not set from the text', () => {
    const { graph, text } = page()
    const { id } = text({
      fontWeight: 300,
      styleRuns: [
        { start: 0, length: 1, style: {} },
        { start: 1, length: 1, style: { fontFamily: 'Montserrat' } },
        { start: 2, length: 1, style: { fontWeight: 700 } }
      ]
    })
    expect(collectGraphFontRequirements(graph, [id]).faces).toEqual([
      ['Lato', 'Light'],
      ['Montserrat', 'Light'],
      ['Lato', 'Bold']
    ])
  })
})

describe('the characters fonts have to draw', () => {
  test('are the ones the case of the text shows, each once', () => {
    const { graph, text } = page()
    const characters = (props: Partial<SceneNode>) =>
      collectGraphFontRequirements(graph, [text(props).id]).characters
    expect(characters({ text: 'abca' })).toBe('abc')
    expect(characters({ text: 'abc', textCase: 'UPPER' })).toBe('ABC')
    expect(characters({ text: 'hello', textCase: 'TITLE' })).toBe('Helo')
  })

  test('come with the texts they are in', () => {
    const { graph, parent, text } = page()
    const { id } = text({})
    expect(collectGraphFontRequirements(graph, [parent.id]).texts.map((node) => node.id)).toEqual([
      id
    ])
  })
})
