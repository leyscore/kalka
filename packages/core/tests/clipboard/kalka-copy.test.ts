import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { sharedGoldPreviewFixture } from '#core-tests/helpers/fig/fixtures'
import { FIXTURES } from '#core-tests/helpers/paths'
import { firstPageId } from '#core-tests/helpers/scene'
import { deflateSync } from 'fflate'
import { fromUint8Array } from 'js-base64'

import { buildKalkaClipboardHTML, parseKalkaClipboard } from '@kalka/core/clipboard'
import {
  getInstanceOverride,
  SceneGraph,
  setInstanceOverride,
  type Fill,
  type SceneNode
} from '@kalka/scene-graph'
import { geometryBlobBounds } from '@kalka/scene-graph/geometry'

import { FigmaAPI } from '#core/figma-api'

/** What a paste reads from a copy of `layers`. */
function copyOf(layers: SceneNode[], graph: SceneGraph) {
  return expectDefined(parseKalkaClipboard(buildKalkaClipboardHTML(layers, graph)))
}

describe('pictures of copied layers', () => {
  function photo(imageHash: string, imageScaleMode: Fill['imageScaleMode']): Partial<SceneNode> {
    const color = { r: 0, g: 0, b: 0, a: 1 }
    const fill: Fill = {
      type: 'IMAGE',
      color,
      opacity: 1,
      visible: true,
      imageHash,
      imageScaleMode
    }
    return { fills: [fill] }
  }

  test('come with them, however deep the layer that shows them', () => {
    const graph = new SceneGraph()
    const pageId = firstPageId(graph)
    const figma = new FigmaAPI(graph)
    const [cat, dog, unused] = [[1, 2, 3], [4, 5, 6], [7]].map((bytes) => Uint8Array.from(bytes))
    const [catHash, dogHash] = [cat, dog, unused].map((bytes) => figma.createImage(bytes).hash)
    const alone = graph.createNode('RECTANGLE', pageId, photo(catHash, 'FIT'))
    const card = graph.createNode('FRAME', pageId)
    graph.createNode('RECTANGLE', card.id, photo(dogHash, 'TILE'))

    const { nodes, images } = copyOf([alone, card], graph)
    expect(images).toEqual(
      new Map([
        [catHash, cat],
        [dogHash, dog]
      ])
    )
    expect(nodes[0].fills).toEqual(alone.fills)
  })

  test('are none when no layer shows any', () => {
    const graph = new SceneGraph()
    const plain = graph.createNode('RECTANGLE', firstPageId(graph))
    expect(copyOf([plain], graph).images.size).toBe(0)
  })
})

describe('changes made to a copied instance', () => {
  test('stay on the layers they were made to', () => {
    const graph = new SceneGraph()
    const pageId = firstPageId(graph)
    const button = graph.createNode('COMPONENT', pageId)
    graph.createNode('TEXT', button.id, { text: 'Default' })
    const instance = expectDefined(graph.createInstance(button.id, pageId))
    const [label] = graph.getChildren(instance.id)
    setInstanceOverride(instance.instanceOverrides, instance.id, label.id, 'text', 'Buy')

    const [copy] = copyOf([instance], graph).nodes
    expect(getInstanceOverride(copy.instanceOverrides, copy.id, label.id, 'text')).toBe('Buy')
    expect(getInstanceOverride(copy.instanceOverrides, copy.id, copy.id, 'text')).toBeUndefined()
  })

  test('are read from copies made before each layer had its own', () => {
    const copied = {
      format: 'kalka/v1',
      nodes: [{ id: 'button', type: 'INSTANCE', overrides: { name: 'Mine', '0:2:text': 'Buy' } }]
    }
    const payload = fromUint8Array(deflateSync(Buffer.from(JSON.stringify(copied))))

    const pasted = parseKalkaClipboard(`<!--(kalka)${payload}(/kalka)-->`)
    const { instanceOverrides } = expectDefined(pasted?.nodes[0])
    expect(getInstanceOverride(instanceOverrides, 'button', 'button', 'name')).toBe('Mine')
    expect(getInstanceOverride(instanceOverrides, 'button', '0:2', 'text')).toBe('Buy')
  })
})

test('the outline of a layer copied from Kalka can be measured', async () => {
  const html = await Bun.file(`${FIXTURES}/clipboard/green-50.kalka.html`).text()
  const swatch = expectDefined(parseKalkaClipboard(html)?.nodes[0])

  expect(swatch.name).toBe('Green/50')
  expect(swatch.fillGeometry[0].commandsBlob).toBeInstanceOf(Uint8Array)
  const { width, height } = expectDefined(geometryBlobBounds(swatch.fillGeometry))
  expect([Math.round(width), Math.round(height)]).toEqual([
    Math.round(swatch.width),
    Math.round(swatch.height)
  ])
})

test('every layer of a real page is copied as it is', async () => {
  const { graph } = await sharedGoldPreviewFixture()
  const page = graph.getChildren(firstPageId(graph))
  const html = buildKalkaClipboardHTML(page, graph)
  expect(html.length).toBeLessThan(5 * 1024 * 1024)

  type Copied = SceneNode & { children?: Copied[] }
  const changed: string[] = []
  let compared = 0
  const compare = (originals: SceneNode[], copies: Copied[]) => {
    expect(copies).toHaveLength(originals.length)
    for (const [index, original] of originals.entries()) {
      const copy = copies[index]
      compared++
      for (const [field, value] of Object.entries(original)) {
        // The drawn picture of a text is made again, and its place in the page is the paste's.
        if (['id', 'parentId', 'childIds', 'textPicture'].includes(field)) continue
        if (JSON.stringify(value) !== JSON.stringify(copy[field as keyof SceneNode]))
          changed.push(`${original.name}: ${field}`)
      }
      compare(graph.getChildren(original.id), copy.children ?? [])
    }
  }
  compare(page, copyOf(page, graph).nodes)
  expect(changed).toEqual([])
  expect(compared).toBeGreaterThan(800)
}, 60_000)
