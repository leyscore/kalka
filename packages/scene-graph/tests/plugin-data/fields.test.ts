import { describe, expect, test } from 'bun:test'

import {
  contentPluginData,
  KALKA_PLUGIN_DATA,
  KALKA_PLUGIN_ID,
  type PluginDataEntry,
  readAllPluginData,
  readPluginData,
  withPluginData
} from '@kalka/scene-graph'
import {
  clearNodeFillOkHCL,
  getNodeOkHCLPayloads,
  setNodeFillOkHCL,
  setNodeStrokeOkHCL
} from '@kalka/scene-graph/color'

import { box, stage } from '../helpers/stage'
import { RED } from '../helpers/tokens'

const { exportSettings, okhcl, textDirection } = KALKA_PLUGIN_DATA

const ours = (key: string, value: string): PluginDataEntry => ({
  pluginId: KALKA_PLUGIN_ID,
  key,
  value
})
const [LTR, RTL] = ['LTR', 'RTL'].map((value) => ours('textDirection', value))
/** What another plugin saved under a key that Kalka has too. */
const THEIRS: PluginDataEntry = { pluginId: 'other', key: 'okhcl', value: 'theirs' }

test('each field that Kalka saves in a layer has a key of its own', () => {
  const keys = Object.values(KALKA_PLUGIN_DATA).map(({ key }) => key)
  expect(keys).toEqual([...new Set(keys)])
})

test('what is part of the design is told from what Kalka only notes', () => {
  const colors = ours('okhcl', '[]')
  const saved = [THEIRS, RTL, ours('librarySource', '{}'), colors]
  expect(contentPluginData(saved)).toEqual([colors, THEIRS])
})

describe('a saved field', () => {
  test('is read if Kalka saved it', () => {
    expect(readPluginData([RTL], textDirection)).toBe('RTL')
    expect(readPluginData([{ ...RTL, pluginId: 'other' }], textDirection)).toBeUndefined()
  })

  test.each(['{not json', '{"scale":2}', '[{"scale":2,"format":"gif"}]'])(
    'is missing if it is broken, as %s is for export settings',
    (value) => {
      expect(readPluginData([ours('exportSettings', value)], exportSettings)).toBeUndefined()
    }
  )

  test('is missing if it has an unknown value', () => {
    const sideways = ours('textDirection', 'SIDEWAYS')
    expect(readPluginData([sideways], textDirection)).toBeUndefined()
  })

  test('is replaced or removed without touching the others', () => {
    const settings = [{ scale: 2, format: 'png' as const }]
    const saved = [ours('exportSettings', '[]'), THEIRS, LTR]
    const replaced = withPluginData(saved, exportSettings, settings)
    expect(replaced).toEqual([THEIRS, LTR, ours('exportSettings', JSON.stringify(settings))])
    expect(readPluginData(replaced, exportSettings)).toEqual(settings)
    expect(withPluginData(replaced, exportSettings, undefined)).toEqual([THEIRS, LTR])
  })
})

test('choosing and clearing OkHCL colors leaves the rest of what a layer has saved', () => {
  const others = [THEIRS, ours('exportSettings', '[{"scale":1,"format":"png"}]')]
  const paint = { type: 'SOLID', color: RED, visible: true, opacity: 1 } as const
  const { graph, layer } = stage(
    box('Box', {
      fills: [paint],
      strokes: [{ ...paint, weight: 1, align: 'INSIDE' }],
      pluginData: others
    })
  )
  const node = layer('Box')
  const color = { h: 30, c: 0.1, l: 0.6, a: 1 }
  graph.updateNode(node.id, setNodeFillOkHCL(node, 0, color))
  graph.updateNode(node.id, setNodeStrokeOkHCL(node, 0, color))
  graph.updateNode(node.id, clearNodeFillOkHCL(node, 0))

  const { pluginData } = layer('Box')
  expect(pluginData.slice(0, others.length)).toEqual(others)
  expect(readAllPluginData(pluginData, okhcl)).toMatchObject([{ kind: 'stroke' }])
  expect(getNodeOkHCLPayloads(layer('Box'))).toHaveLength(1)
})
