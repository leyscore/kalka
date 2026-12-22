import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { SceneGraph, setKeepsWrittenHTML } from '@kalka/scene-graph'

const writeHTML = expectDefined(ALL_TOOLS.find((tool) => tool.name === 'write_html'))
const createClass = expectDefined(ALL_TOOLS.find((tool) => tool.name === 'update_css_class'))

const PAGE = `<style>nav a:hover { color: red }</style>
<nav class="bar"><a href="/visit">Visit</a></nav>`

/** The artboard that `html` makes on an empty page. */
async function written(graph: SceneGraph, html: string) {
  await writeHTML.execute(new FigmaAPI(graph), { html })
  return expectDefined(graph.getChildren(graph.getPages()[0].id).at(-1))
}

describe('the code of a page written as HTML', () => {
  beforeEach(() => setKeepsWrittenHTML(true))
  afterEach(() => setKeepsWrittenHTML(false))

  test('stays as written on its artboard, and each layer names its element', async () => {
    const graph = new SceneGraph()
    const artboard = await written(graph, PAGE)

    expect(artboard.written).toEqual({ html: PAGE })
    const elements = graph
      .flattenTree(artboard.id)
      .flatMap(({ node }) => (node.writtenElement === null ? [] : [node.writtenElement]))
    expect(elements.length).toBeGreaterThan(0)
    expect(new Set(elements).size).toBe(elements.length)
  })

  test('brings along the document classes it uses, and no others', async () => {
    const graph = new SceneGraph()
    await createClass.execute(new FigmaAPI(graph), { name: 'bar', styles: { padding: '7px' } })

    const using = await written(graph, PAGE)
    expect(using.written?.html).toContain('7px')
    expect(using.written?.html).toEndWith(PAGE)

    const plain = '<p class="other">Text</p>'
    expect((await written(graph, plain)).written).toEqual({ html: plain })
  })

  test('is not kept while the setting is off', async () => {
    setKeepsWrittenHTML(false)
    const artboard = await written(new SceneGraph(), PAGE)
    expect(artboard.written).toBeNull()
  })
})
