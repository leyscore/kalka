import { describe, expect, it } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { SceneGraph } from '@kalka/scene-graph'

function setup() {
  const graph = new SceneGraph()
  return { graph, figma: new FigmaAPI(graph) }
}

function tool(name: string) {
  return expectDefined(
    ALL_TOOLS.find((candidate) => candidate.name === name),
    `tool ${name}`
  )
}

describe('page CSS of written HTML', () => {
  it('write_html reads the variables of the page a later section is written into', async () => {
    const { graph, figma } = setup()
    const write = async (args: Record<string, string>) => {
      const result = (await tool('write_html').execute(figma, args)) as { layers: { id: string }[] }
      return expectDefined(graph.getNode(result.layers[0].id), 'written layer')
    }
    const first = await write({
      html: '<style>:root{--ink:#14110f}</style><main style="width:900px"><p>Top</p></main>'
    })
    const section = await write({
      parent_id: first.id,
      html: '<style>.dark{background:var(--ink);padding:8px}</style><section class="dark"><p>More</p></section>'
    })
    expect(section.fills[0]?.color).toMatchObject({ r: 20 / 255, g: 17 / 255 })
  })

  it('write_html paints the page background on the one element written onto a page', async () => {
    const { graph, figma } = setup()
    const write = async (html: string) => {
      const result = (await tool('write_html').execute(figma, { html })) as {
        layers: { id: string }[]
      }
      return expectDefined(graph.getNode(result.layers[0].id), 'written layer')
    }
    const css = '<style>:root{--night:#0b1020}body{background:var(--night)}</style>'
    const bare = await write(`${css}<main style="width:900px"><p>Dark</p></main>`)
    expect(bare.fills[0]?.color).toMatchObject({ r: 11 / 255, g: 16 / 255 })
    const own = await write(`${css}<main style="width:900px;background:#ffffff"><p>Card</p></main>`)
    expect(own.fills).toHaveLength(1)
    expect(own.fills[0]?.color).toMatchObject({ r: 1, g: 1 })
  })
})
