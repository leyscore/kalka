import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { FIXTURES } from '#core-tests/helpers/paths'
import { deflateSync } from 'fflate'
import { fromUint8Array } from 'js-base64'

import { buildKalkaClipboardHTML, parseKalkaClipboard } from '@kalka/core/clipboard'
import { FigmaAPI } from '@kalka/core/figma-api'
import {
  type Fill,
  getInstanceOverride,
  SceneGraph,
  type SceneNode,
  setInstanceOverride
} from '@kalka/scene-graph'
import { geometryBlobBounds } from '@kalka/scene-graph/geometry'

const read = (html: string) => expectDefined(parseKalkaClipboard(html), 'Kalka clipboard')

function desk() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const figma = new FigmaAPI(graph)
  /** Stores an image, and gives the fill that shows it. */
  const image = (bytes: Uint8Array, imageScaleMode: Fill['imageScaleMode'] = 'FILL') => {
    const { hash } = figma.createImage(bytes)
    const fill: Fill = {
      type: 'IMAGE',
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true,
      imageHash: hash,
      imageScaleMode
    }
    return { hash, fill }
  }
  const copy = (...layers: SceneNode[]) => read(buildKalkaClipboardHTML(layers, graph))
  return { graph, page, image, copy }
}

describe('images in a copy', () => {
  test('come with every layer that shows them', () => {
    const { graph, page, image, copy } = desk()
    const [photo, logo] = [Uint8Array.of(10, 20, 30), Uint8Array.of(40, 50, 60)]
    const [first, second] = [image(photo), image(logo, 'FIT')]
    const layers = [first, second].map(({ fill }) =>
      graph.createNode('RECTANGLE', page, { fills: [fill] })
    )
    const { nodes, images } = copy(...layers)
    expect([...images]).toEqual([
      [first.hash, photo],
      [second.hash, logo]
    ])
    expect(nodes.map(({ fills }) => fills)).toEqual([[first.fill], [second.fill]])
  })

  test('are found in the layers of a layer too', () => {
    const { graph, page, image, copy } = desk()
    const bytes = Uint8Array.of(99, 88, 77)
    const { hash, fill } = image(bytes, 'TILE')
    const frame = graph.createNode('FRAME', page)
    graph.createNode('RECTANGLE', frame.id, { fills: [fill] })
    expect([...copy(frame).images]).toEqual([[hash, bytes]])
  })

  test('are left out when the copied layers show none', () => {
    const { graph, page, image, copy } = desk()
    image(Uint8Array.of(1, 2, 3))
    expect(copy(graph.createNode('RECTANGLE', page)).images.size).toBe(0)
  })
})

describe('the overrides of a copied instance', () => {
  const textOf = (instance: SceneNode, layer: string) =>
    getInstanceOverride(instance.instanceOverrides, instance.id, layer, 'text')

  test('are kept', () => {
    const { graph, page, copy } = desk()
    const component = graph.createNode('COMPONENT', page)
    graph.createNode('TEXT', component.id, { text: 'Default' })
    const instance = expectDefined(graph.createInstance(component.id, page), 'instance')
    const [label] = instance.childIds
    setInstanceOverride(instance.instanceOverrides, instance.id, label, 'text', 'Custom')
    const [pasted] = copy(instance).nodes
    expect(pasted.instanceOverrides).toEqual({
      self: expect.any(Map),
      descendants: expect.any(Map)
    })
    expect(textOf(pasted, label)).toBe('Custom')
  })

  test('are read from the flat list of older copies', () => {
    const overrides = { text: 'Self', '0:2:text': 'Custom' }
    const instance = { id: 'instance', type: 'INSTANCE', overrides, children: [] }
    const old = JSON.stringify({ format: 'kalka/v1', nodes: [instance], images: {} })
    const data = fromUint8Array(deflateSync(new TextEncoder().encode(old)))
    const [pasted] = read(`<!--(kalka)${data}(/kalka)-->`).nodes
    expect([textOf(pasted, pasted.id), textOf(pasted, '0:2')]).toEqual(['Self', 'Custom'])
  })
})

test('the outlines of an old copy are byte buffers again', async () => {
  const [green] = read(await Bun.file(`${FIXTURES}/clipboard/green-50.kalka.html`).text()).nodes
  expect(green.name).toBe('Green/50')
  expect(green.fillGeometry[0]?.commandsBlob).toBeInstanceOf(Uint8Array)
  expect(() => geometryBlobBounds(green.fillGeometry)).not.toThrow()
})
