import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { SceneGraph } from '@kalka/scene-graph'

async function run(name: string, figma: FigmaAPI, input: unknown) {
  const tool = ALL_TOOLS.find((candidate) => candidate.name === name)
  if (!tool) throw new Error(`no tool ${name}`)
  return tool.execute(figma, input as never)
}

function setup() {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const screen = figma.createFrame()
  const title = figma.createRectangle()
  const card = figma.createRectangle()
  screen.appendChild(title)
  screen.appendChild(card)
  return { graph, figma, screen, title, card }
}

const fade = {
  property: 'opacity',
  keys: [
    { time: 100, value: 0, easing: 'spring' },
    { time: 600, value: 1, easing: 'out' }
  ]
}
const rise = {
  property: 'position',
  keys: [
    { time: 0, value: [-12.5, 24], easing: 'linear' },
    { time: 400, value: [0, 0], easing: 'out' }
  ]
}

describe('timeline tools', () => {
  test('what animate_layers sets, get_animations reads for the whole screen', async () => {
    const { figma, screen, title, card } = setup()
    await run('animate_layers', figma, {
      layers: [
        { id: title.id, tracks: [fade] },
        { id: card.id, tracks: [rise, fade] }
      ]
    })
    expect(await run('get_animations', figma, { id: screen.id })).toMatchObject({
      layers: [
        { id: title.id, tracks: [fade] },
        { id: card.id, tracks: [rise, fade] }
      ]
    })
  })

  test('an empty list stops a layer and leaves its other CSS', async () => {
    const { graph, figma, screen, title } = setup()
    graph.updateNode(title.id, { style: { cursor: 'pointer' } })
    await run('animate_layers', figma, { layers: [{ id: title.id, tracks: [fade] }] })
    await run('animate_layers', figma, { layers: [{ id: title.id, tracks: [] }] })
    expect(await run('get_animations', figma, { id: screen.id })).toEqual({ layers: [] })
    expect(graph.getNode(title.id)?.style).toEqual({ cursor: 'pointer' })
  })

  test('nothing changes when one of the layers is missing', async () => {
    const { figma, screen, title } = setup()
    const layers = [
      { id: title.id, tracks: [fade] },
      { id: '9:99', tracks: [fade] }
    ]
    expect(await run('animate_layers', figma, { layers })).toHaveProperty('error')
    expect(await run('get_animations', figma, { id: screen.id })).toEqual({ layers: [] })
  })
})
