import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'

import { exportFigFile, initCodec, parseFigFile, SceneGraph } from '@kalka/core'
import { KALKA_PLUGIN_DATA, readPluginData, withPluginData } from '@kalka/scene-graph'

import { readKalkaFolder, writeKalkaFolder } from '#core/io/formats/kalka'

setDefaultTimeout(30_000)

/** A document whose second page keeps its design style and another key of Kalka's. */
function styled() {
  const graph = new SceneGraph()
  const page = graph.addPage('Pricing')
  graph.updateNode(page.id, {
    pluginData: [
      ...withPluginData(page.pluginData, KALKA_PLUGIN_DATA.designStyle, { style: 'Swiss' }),
      { pluginId: 'kalka', key: 'versionSets', value: '[]' }
    ]
  })
  return graph
}

function pricing(graph: SceneGraph) {
  return graph.getPages().find((page) => page.name === 'Pricing')
}

describe('what Kalka keeps on a page is saved with it', () => {
  beforeAll(() => {
    initCodec()
  })

  test('in a .fig file', async () => {
    const read = await parseFigFile((await exportFigFile(styled())).buffer as ArrayBuffer)
    const page = pricing(read)
    expect(readPluginData(page?.pluginData, KALKA_PLUGIN_DATA.designStyle)).toEqual({
      style: 'Swiss'
    })
    expect(page?.pluginData.some((entry) => entry.key === 'versionSets')).toBe(true)
  })

  test('in a Kalka folder', async () => {
    const files = await writeKalkaFolder(styled())
    const read = readKalkaFolder(new Map(files.map((file) => [file.path, file.content])))
    expect(readPluginData(pricing(read)?.pluginData, KALKA_PLUGIN_DATA.designStyle)).toEqual({
      style: 'Swiss'
    })
  })
})
