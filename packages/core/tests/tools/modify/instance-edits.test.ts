import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { exportFigFile, parseFigFile } from '@kalka/core/io/formats/fig'
import { ALL_TOOLS } from '@kalka/core/tools'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

/** A button component, and an instance of it whose label the tools change. */
function setup() {
  const editor = createEditor()
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const button = graph.createNode('COMPONENT', pageId, { name: 'Button', width: 200, height: 40 })
  const main = graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy', fontSize: 14 })
  const instance = graph.createInstance(button.id, pageId, { name: 'Shown' })
  const id = instance?.childIds[0]
  if (!id) throw new Error('No label')
  const call = async (name: string, args: Record<string, unknown>) => {
    const tool = ALL_TOOLS.find((candidate) => candidate.name === name)
    if (!tool) throw new Error(`No ${name}`)
    await tool.execute(new FigmaAPI(graph), v.parse(tool.input, args))
    await settle()
  }
  return { graph, main, id, call }
}

function shownLabel(graph: SceneGraph): SceneNode {
  const instance = Array.from(graph.getAllNodes()).find(({ name }) => name === 'Shown')
  const label = graph.getNode(instance?.childIds[0] ?? '')
  if (!label) throw new Error('No label')
  return label
}

async function reopened(graph: SceneGraph): Promise<SceneNode> {
  const file = await exportFigFile(graph)
  return shownLabel(await parseFigFile(file.slice().buffer, { populate: 'all' }))
}

describe('what a tool changes in an instance', () => {
  const calls: [string, (id: string) => Record<string, unknown>][] = [
    ['update_node', (id) => ({ id, font_size: 30 })],
    ['update_styles', (id) => ({ id, styles: { 'font-size': '30px' } })],
    [
      'batch_update',
      (id) => ({ operations: JSON.stringify([{ id, props: { styles: { 'font-size': '30px' } } }]) })
    ]
  ]
  for (const [name, argsFor] of calls) {
    test(`${name} is kept when the component changes, and in a .fig file`, async () => {
      const { graph, main, id, call } = setup()
      await call(name, argsFor(id))
      expect(shownLabel(graph).fontSize).toBe(30)

      graph.updateNode(main.id, { fontSize: 20, letterSpacing: 2 })
      await settle()
      expect(shownLabel(graph)).toMatchObject({ fontSize: 30, letterSpacing: 2 })
      expect((await reopened(graph)).fontSize).toBe(30)
    })
  }

  test('update_node keeps a text it writes', async () => {
    const { graph, main, id, call } = setup()
    await call('update_node', { id, text: 'Order now' })
    graph.updateNode(main.id, { text: 'Purchase' })
    await settle()
    expect(shownLabel(graph).text).toBe('Order now')
    expect((await reopened(graph)).text).toBe('Order now')
  })

  test('set_font_range keeps the look of some characters', async () => {
    const { graph, main, id, call } = setup()
    await call('set_font_range', { id, start: 0, end: 1, size: 30 })
    const { styleRuns } = shownLabel(graph)
    expect(styleRuns).toHaveLength(1)
    graph.updateNode(main.id, { letterSpacing: 2 })
    await settle()
    expect(shownLabel(graph).styleRuns).toEqual(styleRuns)
  })
})
