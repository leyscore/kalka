import { expect, test } from 'bun:test'

import type { DesignStyleDeclaration } from '#dom-css/index'

import { box, elementAt, layerAt, thereAndBack } from '../layers'

/** One transparent pixel. */
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADElEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

function picture(src: string, style: DesignStyleDeclaration) {
  const { graph, written } = thereAndBack({ ...box('img', style), attrs: { src } })
  return { graph, layer: layerAt(graph, 0), img: elementAt(written, 0) }
}

test('an image on the web keeps its address, and nothing is fetched for it', () => {
  const src = 'https://example.com/hero.png'
  const { graph, layer, img } = picture(src, { width: '320px', height: '180px' })

  expect(layer).toMatchObject({ type: 'FRAME', fills: [] })
  expect(graph.images.size).toBe(0)
  expect(layer.pluginData).toContainEqual({
    pluginId: 'kalka-dom-css',
    key: 'image-source-url',
    value: src
  })
  expect(img).toMatchObject({ tagName: 'img', attrs: { src } })
})

test('an image in the page fills its layer, as high as its ratio makes it', () => {
  const style = { width: '320px', 'aspect-ratio': '16 / 9', 'object-fit': 'contain' }
  const { graph, layer, img } = picture(PIXEL, style)

  expect(layer).toMatchObject({ type: 'FRAME', width: 320, height: 180 })
  expect(layer.fills).toMatchObject([{ type: 'IMAGE', imageScaleMode: 'FIT' }])
  expect([...graph.images.keys()]).toEqual([layer.fills[0].imageHash ?? ''])
  expect(img).toMatchObject({
    tagName: 'img',
    inlineStyle: { 'aspect-ratio': '320 / 180', 'object-fit': 'contain' }
  })
  expect(img.attrs.src).toStartWith('data:image/png;base64,')
})
