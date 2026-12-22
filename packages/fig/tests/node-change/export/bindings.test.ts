import { expect, test } from 'bun:test'

import { BLUE, recordFor, recordsOf, solidPaint } from '#fig-tests/helpers/records'

import type { VariableDataEntry } from '@kalka/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

// A layer opened from a file keeps the paints it had there. A colour can have been bound to a
// variable since, or let go.
const painted: Partial<SceneNode> = { fills: [solidPaint(BLUE)] }

test('a colour bound since the file was opened is written with its variable', () => {
  const graph = new SceneGraph()
  const { id: collectionId } = graph.createCollection('Tokens')
  const { id: brand } = graph.createVariable('Brand', 'COLOR', collectionId, BLUE)
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    ...painted,
    boundVariables: { 'fills/0/color': brand }
  })
  graph.editNodeRaw(node.id, (draft) => {
    const source = structuredClone(draft.source)
    source.id = '1:2'
    source.fig.rawNodeFields = { fillPaints: [solidPaint(BLUE)] }
    draft.source = source
  })
  const [{ fillPaints }] = recordsOf(graph, node.id)
  expect(fillPaints).toMatchObject([{ colorVar: { resolvedDataType: 'COLOR' } }])
})

test('a colour let go since then is written without the variable it had', () => {
  const colorVar: VariableDataEntry = {
    dataType: 'ALIAS',
    resolvedDataType: 'COLOR',
    value: { alias: { guid: { sessionID: 0, localID: 12 } } }
  }
  const opened = { fillPaints: [solidPaint(BLUE, { colorVar })] }
  const [paint] =
    recordFor('RECTANGLE', { ...painted, boundVariables: {} }, opened).fillPaints ?? []
  expect(paint).toMatchObject({ type: 'SOLID', blendMode: 'NORMAL' })
  expect(paint.colorVar).toBeUndefined()
})

test('so is one that Kalka had saved by itself, and other plugins keep what they saved', () => {
  const saved = (pluginId: string, value: string) => ({ pluginId, key: 'boundVariables', value })
  const { pluginData = [] } = recordFor('RECTANGLE', {
    boundVariables: {},
    pluginData: [saved('kalka', '{"fills/0/color":"0:12"}'), saved('other', 'theirs')]
  })
  expect(pluginData.filter(({ key }) => key === 'boundVariables')).toEqual([
    { pluginID: 'other', key: 'boundVariables', value: 'theirs' }
  ])
})
