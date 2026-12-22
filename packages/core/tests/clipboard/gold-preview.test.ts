import { beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { sharedGoldPreviewFixture } from '#core-tests/helpers/fig/fixtures'
import { HEAVY_TEST_TIMEOUT_MS } from '#core-tests/helpers/test-utils'
import { groupBy } from 'es-toolkit/array'

import {
  buildFigmaClipboardHTML,
  buildKalkaClipboardHTML,
  importClipboardNodes,
  initCodec,
  parseFigmaClipboard,
  parseKalkaClipboard
} from '@kalka/core'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

type Tree = SceneNode & { children?: Tree[] }

/** Fields that place a layer in its document, or cache how it is drawn. */
const LOCAL = new Set(['id', 'parentId', 'childIds', 'children', 'textPicture'])

const everyLayer = (graph: SceneGraph, parent: string): SceneNode[] =>
  graph.getChildren(parent).flatMap((layer) => [layer, ...everyLayer(graph, layer.id)])

const everyCopy = (layers: readonly Tree[]): SceneNode[] =>
  layers.flatMap((layer) => [layer, ...everyCopy(layer.children ?? [])])

describe('gold-preview.fig copied whole', () => {
  let graph: SceneGraph
  let page: string

  beforeAll(
    async () => {
      await initCodec()
      graph = (await sharedGoldPreviewFixture()).graph
      page = graph.getPages()[0].id
    },
    { timeout: HEAVY_TEST_TIMEOUT_MS }
  )

  test('comes back from Kalka’s format as it was, in less than 5 MB', () => {
    const html = buildKalkaClipboardHTML(graph.getChildren(page), graph)
    expect(html.length).toBeLessThan(5 * 1024 * 1024)

    const layers = everyLayer(graph, page)
    const copies = everyCopy(expectDefined(parseKalkaClipboard(html), 'Kalka clipboard').nodes)
    expect(copies).toHaveLength(layers.length)
    const changed = layers.flatMap((layer, index) =>
      (Object.keys(layer) as (keyof SceneNode)[])
        .filter((field) => !LOCAL.has(field))
        .filter((field) => JSON.stringify(layer[field]) !== JSON.stringify(copies[index][field]))
        .map((field) => `${layer.name}: ${field}`)
    )
    expect(changed).toEqual([])
  })

  test('keeps clipping, constraints, alignment and arcs through Figma’s format', async () => {
    const html = await buildFigmaClipboardHTML(graph.getChildren(page), graph)
    const { nodes, blobs } = expectDefined(
      await parseFigmaClipboard(expectDefined(html, 'clipboard')),
      'Figma clipboard'
    )
    const target = new SceneGraph()
    const targetPage = target.getPages()[0].id
    importClipboardNodes(nodes, target, targetPage, 0, 0, blobs)

    // The same layers in the same order, but for those that Figma's format cannot tell apart.
    const looks = ({ type, name, width, height }: SceneNode) =>
      [type, name, Math.round(width), Math.round(height)].join('|')
    const pasted = groupBy(everyLayer(target, targetPage), looks)
    const kept = (layer: SceneNode) => ({
      name: layer.name,
      clips: layer.clipsContent,
      constraints: [layer.horizontalConstraint, layer.verticalConstraint],
      align: layer.layoutAlignSelf,
      arc: layer.arcData !== null
    })
    const pairs = everyLayer(graph, page).flatMap((layer) => {
      const match = pasted[looks(layer)]?.shift()
      return match ? [{ before: kept(layer), after: kept(match) }] : []
    })
    expect(pairs.length).toBeGreaterThan(0)
    expect(pairs.map(({ after }) => after)).toEqual(pairs.map(({ before }) => before))
  })
})
