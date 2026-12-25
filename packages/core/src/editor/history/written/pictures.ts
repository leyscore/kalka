import { omit, pick } from 'es-toolkit'

import { encodedImageDataURL, imageDataURL, paintLayers } from '@kalka/dom-css/export'
import type { HTMLSource } from '@kalka/engine'
import { drawsImage, imageDescription, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { layerCSS, type CSSDeclarations } from '@kalka/scene-graph/css-model'

/** An edit of a layer, and the one it is in. */
export interface LayerEdit {
  from: SceneNode
  to: SceneNode
  parent: SceneNode | undefined
}

/** What the CSS table writes a box's paint with, as far as it can. */
const BOX_PAINT = ['background-color', 'background-image', 'background-blend-mode']
/** What only an `<img>` takes from its picture. */
const FITTED = ['aspect-ratio', 'object-fit']

const NAMEABLE = /^[\w-]+$/

const pictureOf = ({ fills }: SceneNode) =>
  fills.find((fill) => fill.visible && drawsImage(fill))?.imageHash

/** Names the pictures of `layer` in CSS as code does, which holds none of their bytes. */
function named(css: string, layer: SceneNode, graph: SceneGraph): string {
  let text = css
  for (const { imageHash } of layer.fills) {
    const bytes = imageHash ? graph.images.get(imageHash) : undefined
    if (!imageHash || !bytes || !NAMEABLE.test(imageHash)) continue
    text = text
      .replaceAll(imageDataURL(bytes), `kalka-image:${imageHash}`)
      .replaceAll(encodedImageDataURL(bytes), `kalka-image%3A${imageHash}`)
  }
  return text
}

/** The whole paint of a box, its pictures as background images. */
function boxPaint(graph: SceneGraph, layer: SceneNode, parent: SceneNode | undefined) {
  const style = layerCSS(layer, parent)
  const paint = { css: (_field: string, value: string) => value, style, isPicture: false }
  const css = { ...pick(style, BOX_PAINT), ...paintLayers(graph, layer, paint) }
  return new Map(Object.entries(css).map(([name, value]) => [name, named(value, layer, graph)]))
}

/**
 * The style `edits` of a layer that shows or showed pictures, for an element that is no `<img>`:
 * its fields say nothing of where a picture comes from, which a background has to name.
 */
export function paintedEdits(
  graph: SceneGraph,
  tag: string | undefined,
  { from, to, parent }: LayerEdit,
  edits: CSSDeclarations
): CSSDeclarations {
  const isPainted = tag !== 'img' && to.type !== 'TEXT'
  if (!isPainted || (!pictureOf(from) && !pictureOf(to))) return edits
  const before = boxPaint(graph, from, parent)
  const after = boxPaint(graph, to, parent)
  // The shorthand set back takes along all that it sets.
  const isReset = 'background' in edits
  const gone = [...before.keys()].filter((name) => !after.has(name))
  const changed = [...after].filter(([name, value]) => isReset || before.get(name) !== value)
  return {
    ...omit(edits, [...BOX_PAINT, ...FITTED]),
    ...Object.fromEntries(gone.map((name) => [name, 'initial'])),
    ...Object.fromEntries(changed)
  }
}

/** Has an `<img>` show the picture its layer was given in place of the one it had. */
export function writePicture(
  source: HTMLSource,
  id: number,
  graph: SceneGraph,
  { from, to }: LayerEdit
): void {
  const hash = pictureOf(to)
  if (!hash || hash === pictureOf(from) || source.element(id)?.name !== 'img') return
  const bytes = graph.images.get(hash)
  if (!bytes) return
  const value = named(imageDataURL(bytes), to, graph)
  source.edit({ op: 'attribute', id, name: 'src', value })
  source.edit({ op: 'attribute', id, name: 'srcset', value: null })
}

/** Has an element say of its picture what its layer now does, and not what it did. */
export function writeDescription(source: HTMLSource, id: number, { from, to }: LayerEdit): void {
  const description = imageDescription(to)
  if (description === imageDescription(from)) return
  const set = (name: string, value: string | null) =>
    source.edit({ op: 'attribute', id, name, value })
  if (source.element(id)?.name === 'img') {
    set('alt', description ?? null)
    return
  }
  set('role', description ? 'img' : null)
  set('aria-label', description || null)
  set('aria-hidden', description === '' ? 'true' : null)
}
