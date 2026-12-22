import { beforeEach, describe, expect, test } from 'bun:test'

import { BLUE, solid } from '#core-tests/helpers/canvas/stage'

import { FigmaAPI } from '@kalka/core/figma-api'
import { importSVG } from '@kalka/core/tools'
import { SceneGraph } from '@kalka/scene-graph'

describe('import_svg', () => {
  const ARROW = '<svg viewBox="0 0 24 16"><path d="M0 0L24 8L0 16Z" fill="currentColor"/></svg>'
  let graph: SceneGraph
  let figma: FigmaAPI

  beforeEach(() => {
    graph = new SceneGraph()
    figma = new FigmaAPI(graph)
  })

  /** Runs the tool and gives back the layer it says it made. */
  async function imported(args: Record<string, unknown>) {
    const result = await importSVG.execute(figma, args)
    const { id, name, type } = result as { id: string; name: string; type: string }
    const root = graph.getNode(id)
    expect(root).toMatchObject({ name, type })
    expect(type).toBe('FRAME')
    return { root, layers: graph.getChildren(id) }
  }

  test('puts the drawing where asked, named and colored as asked', async () => {
    const args = { svg: ARROW, name: 'Next', x: 100, y: 200, color: '#0000FF' }
    const { root, layers } = await imported(args)
    expect(root).toMatchObject({ name: 'Next', x: 100, y: 200, width: 24, height: 16 })
    expect(layers).toMatchObject([{ type: 'VECTOR', fills: [solid(BLUE)] }])
    expect(layers[0].vectorNetwork?.vertices).toHaveLength(3)
  })

  test('says when there is nothing it can draw', async () => {
    const result = await importSVG.execute(figma, { svg: '<svg viewBox="0 0 9 9"></svg>' })
    expect(result).toEqual({ error: expect.stringContaining('No supported SVG elements') })
  })

  test('refuses to run without markup, leaving the page alone', () => {
    const before = graph.nodeCount
    expect(() => importSVG.execute(figma, { name: 'Next' })).toThrow('Expected "svg"')
    expect(graph.nodeCount).toBe(before)
  })

  test('loads the fonts its text uses before creating the text', async () => {
    const loaded: Array<{ family: string; style: string; texts: number }> = []
    figma.loadFontAsync = async (font) => {
      loaded.push({ ...font, texts: graph.nodesOfType('TEXT').length })
    }
    await imported({
      svg: '<svg viewBox="0 0 200 60"><text y="30" font-weight="700">Bold <tspan font-style="italic">tilt</tspan></text></svg>'
    })
    expect(loaded).toEqual([
      { family: 'Inter', style: 'Bold', texts: 0 },
      { family: 'Inter', style: 'Bold Italic', texts: 0 }
    ])
    expect(graph.nodesOfType('TEXT')).toHaveLength(1)
  })
})
