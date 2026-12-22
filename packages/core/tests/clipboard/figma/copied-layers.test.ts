import { beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { sharedGoldPreviewFixture } from '#core-tests/helpers/fig/fixtures'
import { FIXTURES } from '#core-tests/helpers/paths'
import { firstPageId } from '#core-tests/helpers/scene'
import { loadInter } from '#core-tests/helpers/text'
import { pick } from 'es-toolkit/object'

import { buildFigmaClipboardHTML, importClipboardNodes, parseFigmaClipboard } from '@kalka/core'
import { initCodec } from '@kalka/kiwi/fig/codec'
import { SceneGraph, slotPropertyId, type SceneNode } from '@kalka/scene-graph'

import { FigmaAPI } from '#core/figma-api'

beforeAll(async () => {
  await initCodec()
  await loadInter()
})

async function copyOf(layers: SceneNode[], graph: SceneGraph) {
  const html = expectDefined(await buildFigmaClipboardHTML(layers, graph))
  return expectDefined(await parseFigmaClipboard(html))
}

/** The layers pasted in a new document, from what Figma reads of a copy. */
async function pasted(layers: SceneNode[], graph: SceneGraph) {
  const { nodes, blobs } = await copyOf(layers, graph)
  const target = new SceneGraph()
  const ids = importClipboardNodes(nodes, target, firstPageId(target), 0, 0, blobs)
  return { target, layers: ids.map((id) => expectDefined(target.getNode(id))) }
}

describe('layers copied to Figma', () => {
  test('come back with their look, their layout and what they hold', async () => {
    const graph = new SceneGraph()
    const look: Partial<SceneNode> = {
      name: 'Overview',
      width: 300,
      height: 200,
      cornerRadius: 12,
      fills: [
        {
          type: 'SOLID',
          color: { r: 1, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          blendMode: 'NORMAL'
        }
      ],
      layoutMode: 'HORIZONTAL',
      itemSpacing: 16,
      paddingLeft: 20,
      paddingTop: 12,
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED'
    }
    const card = graph.createNode('FRAME', firstPageId(graph), look)
    for (const text of ['Revenue', 'Every sale of the month'])
      graph.createNode('TEXT', card.id, { text, fontFamily: 'Inter', width: 100, height: 20 })

    const { target, layers } = await pasted([card], graph)
    expect(layers).toHaveLength(1)
    expect(pick(layers[0], Object.keys(look) as (keyof SceneNode)[])).toEqual<unknown>(look)
    expect(target.getChildren(layers[0].id).map(({ text }) => text)).toEqual([
      'Revenue',
      'Every sale of the month'
    ])
  })

  test('an instance comes back with its component, unchanged', async () => {
    const graph = new SceneGraph()
    const pageId = firstPageId(graph)
    const button = graph.createNode('COMPONENT', pageId, { name: 'Button' })
    graph.createNode('TEXT', button.id, { text: 'Buy' })
    const instance = expectDefined(graph.createInstance(button.id, pageId))

    const { target, layers } = await pasted([button, instance], graph)
    const copy = expectDefined(layers.find(({ type }) => type === 'INSTANCE'))
    expect(target.getNode(copy.componentId ?? '')?.name).toBe('Button')
    const [label] = target.getChildren(copy.id)
    expect(label.text).toBe('Buy')
    expect(label.source.editedFields).toEqual([])
  })

  test('what fills a slot is copied, and each text keeps its own layout', async () => {
    const graph = new SceneGraph()
    const pageId = firstPageId(graph)
    const card = graph.createNode('COMPONENT', pageId, {
      componentPropertyDefinitions: [{ id: 'body', name: 'Body', type: 'SLOT', defaultValue: '' }]
    })
    graph.createNode('FRAME', card.id, {
      name: 'Body',
      componentPropertyReferences: [{ propertyId: 'body', field: 'SLOT_CONTENT' }]
    })
    const instance = expectDefined(graph.createInstance(card.id, pageId))
    const slot = expectDefined(graph.getChildren(instance.id).find(slotPropertyId))
    const type = { fontFamily: 'Inter', width: 200, height: 24 }
    graph.createNode('TEXT', slot.id, { ...type, text: 'In the slot' })
    graph.updateNode(instance.id, { componentPropertyAssignments: { body: '' } })
    const after = graph.createNode('TEXT', pageId, { ...type, text: 'Hi' })

    const { nodes } = await copyOf([instance, after], graph)
    expect(nodes.filter(({ isSlotContent }) => isSlotContent).map(({ name }) => name)).toEqual([
      'Body'
    ])
    const layouts = nodes
      .filter(({ type }) => type === 'TEXT')
      .map(({ textData, derivedTextData }) => [
        textData?.characters,
        derivedTextData?.logicalIndexToCharacterOffsetMap?.length
      ])
    expect(layouts).toEqual(
      expect.arrayContaining([
        ['In the slot', 11],
        ['Hi', 2]
      ])
    )
  })

  test('a picture shown twice is copied once, under the name Figma checks it by', async () => {
    const graph = new SceneGraph()
    const bytes = await Bun.file(`${FIXTURES}/vectorize/python_logo.png`).bytes()
    const { hash } = new FigmaAPI(graph).createImage(bytes)
    const fills: SceneNode['fills'] = [
      {
        type: 'IMAGE',
        imageHash: hash,
        imageScaleMode: 'FILL',
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true
      }
    ]
    const layers = [1, 2].map(() => graph.createNode('RECTANGLE', firstPageId(graph), { fills }))

    const { nodes, blobs } = await copyOf(layers, graph)
    const [first, second] = nodes.flatMap(({ fillPaints = [] }) => fillPaints)
    expect(first.image?.hash).toEqual(Bun.SHA1.hash(bytes) as Uint8Array)
    expect(second.image).toEqual(first.image)
    expect(blobs[first.image?.dataBlob ?? -1]).toEqual(bytes)
    expect(blobs.filter((blob) => Bun.deepEquals(blob, bytes))).toHaveLength(1)
    // Copying leaves the document as it was.
    expect(layers[0].fills).toEqual(fills)
    expect(graph.images.get(hash)).toBe(bytes)
  })
})

test('a page made in Figma comes back with how its layers clip, stick and stretch', async () => {
  const { graph } = await sharedGoldPreviewFixture()
  const { target } = await pasted(graph.getChildren(firstPageId(graph)), graph)

  /** The layers under a layer, by what they are, in the order they are drawn. */
  const byKind = (source: SceneGraph) => {
    const kinds = new Map<string, SceneNode[]>()
    const collect = (parentId: string) => {
      for (const layer of source.getChildren(parentId)) {
        const size = `${Math.round(layer.width)}x${Math.round(layer.height)}`
        const kind = `${layer.type} ${layer.name} ${size}`
        kinds.set(kind, [...(kinds.get(kind) ?? []), layer])
        collect(layer.id)
      }
    }
    collect(firstPageId(source))
    return kinds
  }
  const kept = (layer: SceneNode) => [
    layer.clipsContent,
    layer.horizontalConstraint,
    layer.verticalConstraint,
    layer.layoutAlignSelf,
    layer.arcData !== null
  ]

  const copies = byKind(target)
  let compared = 0
  for (const [kind, originals] of byKind(graph)) {
    const found = (copies.get(kind) ?? []).slice(0, originals.length)
    compared += found.length
    expect(found.map(kept), kind).toEqual(originals.slice(0, found.length).map(kept))
  }
  expect(compared).toBeGreaterThan(500)
}, 60_000)
