import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { applyPersona, personaAvailable, resolvePlayState } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { SceneGraph, setKeepsWrittenHTML, type SceneNode } from '@kalka/scene-graph'

const PAGE = `<style>
  body { background: white }
  @media (prefers-color-scheme: dark) { body { background: black } }
</style>
<h1>Orders</h1>
<ul class="list"><li><p>John Doe</p></li><li><p>Ann Lee</p></li><li><p>Bo Chan</p></li></ul>`

async function written() {
  const graph = new SceneGraph()
  const write = expectDefined(ALL_TOOLS.find((tool) => tool.name === 'write_html'))
  await write.execute(new FigmaAPI(graph), { html: PAGE })
  const screen = expectDefined(graph.getChildren(graph.getPages()[0].id).at(-1))
  return { graph, screen }
}

const codeOf = (graph: SceneGraph, { id }: SceneNode) => graph.getNode(id)?.written?.html

describe('presenting a page kept as it was written', () => {
  beforeEach(() => setKeepsWrittenHTML(true))
  afterEach(() => setKeepsWrittenHTML(false))

  test('a persona changes the code of the copy it is shown, and no other', async () => {
    const { graph, screen } = await written()
    const text = expectDefined(graph.flattenTree(screen.id).find(({ node }) => node.text === 'Ann Lee'))
    const copy = resolvePlayState(graph, screen.id, new Map(), undefined, (shown) => {
      shown.updateNode(text.node.id, { text: 'Zoe' })
      shown.updateNode(expectDefined(text.node.parentId), { visible: false })
    })
    expect(codeOf(copy, screen)).toContain('<li style="display: none !important"><p>Zoe</p></li>')
    expect(codeOf(graph, screen)).toBe(PAGE)
  })

  test('at rest it is the same code', async () => {
    const { graph, screen } = await written()
    const copy = resolvePlayState(graph, screen.id, new Map())
    expect(copy.getNode(screen.id)?.written).toEqual(screen.written)
  })

  test('on a phone its window is narrower, and its code the same', async () => {
    const { graph, screen } = await written()
    const copy = resolvePlayState(graph, screen.id, new Map(), undefined, (shown) =>
      applyPersona(shown, screen.id, 'mobile', { width: 393 })
    )
    expect(copy.getNode(screen.id)?.width).toBe(393)
    expect(codeOf(copy, screen)).toBe(PAGE)
  })

  test('it can be seen in the dark when it says how it looks there', async () => {
    const { graph } = await written()
    expect(personaAvailable(graph, 'dark')).toBe(true)
  })
})
