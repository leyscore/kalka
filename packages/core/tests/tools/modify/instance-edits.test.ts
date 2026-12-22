import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'
import { followed, reopened } from '#core-tests/helpers/followed'
import { component, stage, words } from '#core-tests/helpers/stage'
import * as v from 'valibot'

import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** A button component, and an instance of it whose label the tools change. */
function setup() {
  const label = words('Label', { text: 'Buy', fontSize: 14 })
  const s = stage([component('Button', { width: 200, height: 40 }, label)])
  const { graph } = s.editor
  const [id] = s.place('Button', 'Shown').childIds
  const call = async (name: string, args: Record<string, unknown>) => {
    const tool = ALL_TOOLS.find((each) => each.name === name)
    if (!tool) throw new Error(`No ${name}`)
    await tool.execute(new FigmaAPI(graph), v.parse(tool.input, args))
    await followed()
  }
  return { graph, main: s.layer('Label'), id, call }
}

function shownLabel(graph: SceneGraph): SceneNode {
  const instance = Array.from(graph.getAllNodes()).find(({ name }) => name === 'Shown')
  return getNodeOrThrow(graph, instance?.childIds[0] ?? '')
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
      await followed()
      expect(shownLabel(graph)).toMatchObject({ fontSize: 30, letterSpacing: 2 })
      expect(shownLabel(await reopened(graph)).fontSize).toBe(30)
    })
  }

  test('update_node keeps a text it writes', async () => {
    const { graph, main, id, call } = setup()
    await call('update_node', { id, text: 'Order now' })
    graph.updateNode(main.id, { text: 'Purchase' })
    await followed()
    expect(shownLabel(graph).text).toBe('Order now')
    expect(shownLabel(await reopened(graph)).text).toBe('Order now')
  })

  test('set_font_range keeps the look of some characters', async () => {
    const { graph, main, id, call } = setup()
    await call('set_font_range', { id, start: 0, end: 1, size: 30 })
    const { styleRuns } = shownLabel(graph)
    expect(styleRuns).toHaveLength(1)
    graph.updateNode(main.id, { letterSpacing: 2 })
    await followed()
    expect(shownLabel(graph).styleRuns).toEqual(styleRuns)
  })
})
