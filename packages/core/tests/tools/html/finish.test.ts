import { describe, expect, it } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS, finishesScreen, showFinishedScreen } from '@kalka/core/tools'
import { SceneGraph } from '@kalka/scene-graph'

const writeHTML = expectDefined(
  ALL_TOOLS.find((tool) => tool.name === 'write_html'),
  'write_html'
)

function setup(exportImage: NonNullable<FigmaAPI['exportImage']>) {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  figma.exportImage = exportImage
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Desktop',
    width: 800,
    height: 600
  })
  return { figma, frame }
}

describe('a write that finishes a screen', () => {
  it('is a write_html marked done that wrote layers', () => {
    expect(finishesScreen(writeHTML, { done: true }, { layers: [] })).toBe(true)
    expect(finishesScreen(writeHTML, {}, { layers: [] })).toBe(false)
    expect(finishesScreen(writeHTML, { done: true }, { error: 'Nothing visible' })).toBe(false)
    expect(finishesScreen({ name: 'render' }, { done: true }, { layers: [] })).toBe(false)
  })

  it('shows the whole artboard of the section it wrote, with its lint and layers', async () => {
    const drawn: string[][] = []
    const { figma, frame } = setup(async (ids) => {
      drawn.push(ids)
      return new Uint8Array([1, 2, 3])
    })
    const written = await writeHTML.execute(figma, {
      parent_id: frame.id,
      html: '<section data-kalka-name="Hero" style="padding:24px"><h1>Slow coffee</h1></section>',
      done: true
    })
    const screen = expectDefined(await showFinishedScreen(figma, written), 'finished screen')
    expect(drawn).toEqual([[frame.id]])
    expect(screen).toMatchObject({ id: frame.id, pictured: true })
    expect(screen.result).toMatchObject({ mimeType: 'image/png', base64: 'AQID' })
    expect(screen.result.issues).toBeArray()
    expect(String(screen.result.layers)).toContain('Hero')
  })

  it('draws a heavy picture as a JPG, so the client still takes the result', async () => {
    const { figma, frame } = setup(async (_ids, { format }) =>
      format === 'PNG' ? new Uint8Array(600_000) : new Uint8Array(3)
    )
    const written = await writeHTML.execute(figma, { parent_id: frame.id, html: '<p>Hi</p>' })
    const screen = expectDefined(await showFinishedScreen(figma, written), 'finished screen')
    expect(screen.result.mimeType).toBe('image/jpeg')
  })

  it('keeps the write when its picture fails, and says why', async () => {
    const { figma, frame } = setup(async () => {
      throw new Error('No renderer')
    })
    const written = await writeHTML.execute(figma, { parent_id: frame.id, html: '<p>Hi</p>' })
    const screen = expectDefined(await showFinishedScreen(figma, written), 'finished screen')
    expect(screen.pictured).toBe(false)
    expect(screen.result).toMatchObject({ picture: 'No renderer' })
    expect(screen.result).not.toHaveProperty('error')
  })
})
