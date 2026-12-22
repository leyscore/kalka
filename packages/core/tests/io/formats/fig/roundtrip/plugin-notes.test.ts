import { beforeAll, expect, test } from 'bun:test'

import { parseFixture } from '#core-tests/helpers/fig/fixtures'

import { FigmaAPI } from '@kalka/core'
import { initCodec } from '@kalka/core/kiwi'
import { materializeDocument } from '@kalka/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { deduplicateNodeChangePluginData } from '@kalka/kiwi/fig/parse'
import { SceneGraph } from '@kalka/scene-graph'

import { named, reopen } from './reopen'

beforeAll(initCodec)

/** A layer opened from a file in which plugins left these notes. */
function opened(notes: Pick<NodeChange, 'pluginData' | 'pluginRelaunchData'>) {
  const guid = (localID: number) => ({ sessionID: 1, localID })
  const within = (localID: number) => ({ parentIndex: { guid: guid(localID), position: '!' } })
  const records: NodeChange[] = [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', ...within(0) },
    { guid: guid(2), type: 'FRAME', name: 'Noted', ...within(1), ...notes }
  ]
  deduplicateNodeChangePluginData(records)
  const { graph } = materializeDocument(records)
  return { graph, node: named(graph, 'Noted') }
}

function asPlugin(graph: SceneGraph) {
  const layer = new FigmaAPI(graph).getNodeById(named(graph, 'Noted').id)
  if (!layer) throw new Error('No layer')
  return layer
}

test('private and shared notes are saved with the layer', async () => {
  const graph = new SceneGraph()
  graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Noted' })
  asPlugin(graph).setPluginData('tone', '{"l":0.7}')
  asPlugin(graph).setSharedPluginData('tokens', 'accent', 'brand/500')

  const reopened = await reopen(graph)

  expect(named(reopened, 'Noted').pluginData).toContainEqual({
    pluginId: 'kalka',
    key: 'tone',
    value: '{"l":0.7}'
  })
  expect(asPlugin(reopened).getSharedPluginData('tokens', 'accent')).toBe('brand/500')
  expect(asPlugin(reopened).getSharedPluginDataKeys('tokens')).toEqual(['accent'])
})

test.each([
  ['changed', 'new', ['new']],
  ['erased', '', []]
])(
  'a shared note of the file, once %s, is not saved beside the old one',
  async (_how, value, left) => {
    const { graph } = opened({
      pluginData: [
        { pluginID: 'tokens', key: 'tokens/accent', value: 'old' },
        { pluginID: 'tokens', key: 'tokens/ground', value: 'white' }
      ]
    })
    expect(asPlugin(graph).getSharedPluginDataKeys('tokens')).toEqual(['accent', 'ground'])
    expect(asPlugin(graph).getSharedPluginData('tokens', 'accent')).toBe('old')

    asPlugin(graph).setSharedPluginData('tokens', 'accent', value)
    const reopened = await reopen(graph)

    const accents = named(reopened, 'Noted').pluginData.filter(({ key }) => key === 'tokens/accent')
    expect(accents.map((note) => note.value)).toEqual(left)
    expect(asPlugin(reopened).getSharedPluginData('tokens', 'accent')).toBe(value)
    expect(asPlugin(reopened).getSharedPluginData('tokens', 'ground')).toBe('white')
  }
)

// Damaged files hold the same note millions of times.
test('a note repeated in the file is read once, the others are all kept', () => {
  const direction = { key: 'textDirection', value: 'RTL' }
  const other = { key: 'layoutDirection', value: 'LTR' }
  const edit = { command: 'edit', message: 'Edit', isDeleted: false }
  const setUp = { command: 'set-up', message: 'Set up', isDeleted: true }
  const { node } = opened({
    pluginData: [
      { pluginID: 'kalka', ...direction },
      { pluginID: 'kalka', ...direction },
      { pluginID: 'kalka', ...other },
      { pluginID: 'charts', ...direction }
    ],
    pluginRelaunchData: [
      { pluginID: 'charts', ...edit },
      { pluginID: 'charts', ...edit },
      { pluginID: 'maps', ...setUp }
    ]
  })

  expect(node.pluginData).toEqual([
    { pluginId: 'kalka', ...direction },
    { pluginId: 'kalka', ...other },
    { pluginId: 'charts', ...direction }
  ])
  expect(node.pluginRelaunchData).toEqual([
    { pluginId: 'charts', ...edit },
    { pluginId: 'maps', ...setUp }
  ])
})

test('a layer without notes has empty lists', () => {
  const { node } = opened({ pluginData: [], pluginRelaunchData: [] })

  expect([node.pluginData, node.pluginRelaunchData]).toEqual([[], []])
})

test('the commands plugins left on the layers of a real file are read', async () => {
  const graph = await parseFixture('gold-preview.fig')
  const commands = [...graph.getAllNodes()].flatMap(({ pluginRelaunchData }) => pluginRelaunchData)

  expect(commands).not.toBeEmpty()
  const kinds = ['pluginId', 'command', 'message', 'isDeleted'] as const
  expect(kinds.map((kind) => typeof commands[0][kind])).toEqual([
    'string',
    'string',
    'string',
    'boolean'
  ])
})
