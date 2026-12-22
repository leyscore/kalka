import { describe, expect, test } from 'bun:test'

import { record } from '#core-tests/helpers/fig/records'
import { add } from '#core-tests/helpers/sketch'

import { effectiveFigmaRawNodeFields, materializeDocument } from '@kalka/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { MAX_EXPORT_SCALE, SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { named, reopen, savedRecords } from './reopen'

type FigmaSettings = NonNullable<NodeChange['exportSettings']>

const scaled = (imageType: string, value: number) =>
  ({ imageType, constraint: { type: 'CONTENT_SCALE', value } }) as FigmaSettings[number]

describe('the formats a layer is exported to', () => {
  test('are there again after saving, also those Figma does not have', async () => {
    const graph = new SceneGraph()
    const exportSettings: SceneNode['exportSettings'] = [
      { format: 'png', scale: 2 },
      { format: 'webp', scale: 3 },
      { format: 'pptx', scale: 1 }
    ]
    add(graph, 'RECTANGLE', 'Banner', { exportSettings })
    expect(named(await reopen(graph), 'Banner').exportSettings).toEqual(exportSettings)
  })

  test('take no room in the file for a layer without any', async () => {
    const graph = new SceneGraph()
    add(graph, 'RECTANGLE', 'Banner')
    const saved = (await savedRecords(graph)).find(({ name }) => name === 'Banner')
    expect(saved).toBeDefined()
    const noted = (saved?.pluginData ?? []).filter(({ pluginID }) => pluginID === 'kalka')
    expect(noted.map(({ key }) => key)).not.toContain('exportSettings')
  })
})

describe('the formats that a layer has in Figma', () => {
  function openWith(...exportSettings: FigmaSettings) {
    const { graph } = materializeDocument([
      record(1, 'DOCUMENT'),
      record(2, 'CANVAS', {}, 1),
      record(3, 'FRAME', { name: 'Banner', size: { x: 100, y: 100 }, exportSettings }, 2)
    ])
    return { graph, banner: named(graph, 'Banner') }
  }

  test('are read, without those that Kalka does not make', () => {
    const { banner } = openWith(scaled('PNG', 2), scaled('GIF', 4))
    expect(banner.exportSettings).toEqual([{ format: 'png', scale: 2 }])
  })

  test('are no larger than Kalka can make them', () => {
    const { banner } = openWith(scaled('PNG', 999_999))
    expect(banner.exportSettings).toEqual([{ format: 'png', scale: MAX_EXPORT_SCALE }])
  })

  test('do not come back once all of them are removed', async () => {
    const { graph, banner } = openWith(scaled('PNG', 2))
    graph.updateNode(banner.id, { exportSettings: [] })

    // What the file said is kept, but no longer holds.
    expect(banner.source.fig.rawNodeFields.exportSettings).toBeDefined()
    expect(effectiveFigmaRawNodeFields(banner).exportSettings).toBeUndefined()
    expect(named(await reopen(graph), 'Banner').exportSettings).toEqual([])
  })
})
