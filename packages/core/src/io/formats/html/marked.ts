import { isSafeAttribute } from '@kalka/dom-css/export'
import type { HTMLSource } from '@kalka/engine'
import {
  editWritten,
  LAYER_MARK,
  WRITTEN_BARE_BODY_CSS,
  WRITTEN_ELEMENT_ATTR,
  writtenMarkup,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/**
 * A page kept as it was written, as a prototype plays it outside Kalka: its own code, each element
 * that is a layer marked with its id, and nothing in it that runs, since the prototype says where
 * a click goes.
 */

const MARKED = new RegExp(` ${WRITTEN_ELEMENT_ATTR}="(\\d+)"`, 'g')

/** What runs, or shows another page in place of this one. */
const RUNS = new Set(['script', 'base', 'object', 'embed', 'applet', 'frameset'])

function takeOutWhatRuns(source: HTMLSource): void {
  for (const { id, name, attributes = {}, written } of source.elements(source.outline()[0].id)) {
    if (!written || name === undefined) continue
    // One that was in another is gone with it, which the page then says.
    if (RUNS.has(name) || (name === 'meta' && 'http-equiv' in attributes)) {
      source.edit({ op: 'remove', id })
      continue
    }
    for (const [attribute, value] of Object.entries(attributes))
      if (!isSafeAttribute(attribute, value))
        source.edit({ op: 'attribute', id, name: attribute, value: null })
  }
}

/** The code of `artboard` with its layers marked; undefined where the engine is off. */
export function markedPage(graph: SceneGraph, artboard: SceneNode): string | undefined {
  if (!artboard.written) return undefined
  const layers = new Map<string, string>()
  for (const { node } of [{ node: artboard }, ...graph.flattenTree(artboard.id)]) {
    const own = String(node.writtenElement)
    if (node.writtenElement !== null && !layers.has(own)) layers.set(own, node.id)
  }
  const code = editWritten(artboard.written, (source) => {
    takeOutWhatRuns(source)
    if (artboard.writtenElement !== null) return
    const nodes = source.elements(source.outline()[0].id)
    const whole = ['body', 'html'].flatMap(
      (tag) => nodes.find(({ name, written }) => written && name === tag) ?? []
    )
    if (whole.length > 0) layers.set(String(whole[0].id), artboard.id)
  })
  const html = writtenMarkup(code, artboard.width)?.replace(MARKED, (_mark, own: string) => {
    const layer = layers.get(own)
    return layer === undefined ? '' : ` ${LAYER_MARK}="${layer}"`
  })
  if (html === undefined) return undefined
  if (artboard.writtenElement !== null) return `${html}<style>${WRITTEN_BARE_BODY_CSS}</style>`
  // A page written without a body of its own is given one, which stands for the screen.
  const hasBody = [...layers.values()].includes(artboard.id)
  return hasBody ? html : `<body ${LAYER_MARK}="${artboard.id}">${html}</body>`
}
