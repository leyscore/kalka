import type { MeasuredGeometry } from '@kalka/dom-css/export'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** Texts beside elements, by the layer that holds them: they have no element of their own. */
function textsBesideElements(
  graph: SceneGraph,
  artboardId: string,
  elementOf: (id: string) => Element | undefined
): Map<string, SceneNode[]> {
  const beside = new Map<string, SceneNode[]>()
  for (const { node } of graph.flattenTree(artboardId)) {
    if (node.type !== 'TEXT' || node.writtenElement === null || !node.parentId) continue
    if (elementOf(node.id)) continue
    const texts = beside.get(node.parentId)
    if (texts) texts.push(node)
    else beside.set(node.parentId, [node])
  }
  return beside
}

/** The box of a text layer whose words the browser drew at `words`, in lines of `lineHeight`. */
function boxAround(
  layer: SceneNode,
  words: Range,
  lineHeight: number,
  parent: DOMRect
): MeasuredGeometry | null {
  const drawn = words.getBoundingClientRect()
  if (drawn.width === 0 && drawn.height === 0) return null
  const lines = new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size
  const height = Number.isFinite(lineHeight) ? lines * lineHeight : drawn.height
  // A little room, as an import leaves it. A line aligned in a wider box keeps that box.
  const hugged = Math.ceil(drawn.width) + 1
  const keepsBox = lines === 1 && layer.textAutoResize !== 'WIDTH_AND_HEIGHT'
  const width = keepsBox ? Math.max(layer.width, hugged) : hugged
  const spare = width - drawn.width
  let before = 0
  if (layer.textAlignHorizontal === 'CENTER') before = spare / 2
  else if (layer.textAlignHorizontal === 'RIGHT') before = spare
  return {
    x: drawn.left - before - parent.left,
    y: drawn.top + (drawn.height - height) / 2 - parent.top,
    width,
    height
  }
}

/**
 * Reads where a page shown from its code draws the words that stand beside elements, such as a
 * link's after its icon. They follow each other in their parent as their layers do; where it
 * holds more or fewer of them than there are layers, nothing says which is which.
 */
export function measureTextsBesideElements(
  graph: SceneGraph,
  artboardId: string,
  elementOf: (id: string) => Element | undefined
): Map<string, MeasuredGeometry> {
  const measured = new Map<string, MeasuredGeometry>()
  for (const [parentId, layers] of textsBesideElements(graph, artboardId, elementOf)) {
    const parent = elementOf(parentId)
    const view = parent?.ownerDocument.defaultView
    if (!parent || !view) continue
    const texts = [...parent.childNodes].filter(
      (child) => child.nodeType === child.TEXT_NODE && child.textContent?.trim()
    )
    if (texts.length !== layers.length) continue
    const lineHeight = Number.parseFloat(view.getComputedStyle(parent).lineHeight)
    const around = parent.getBoundingClientRect()
    for (const [at, text] of texts.entries()) {
      const words = parent.ownerDocument.createRange()
      words.selectNodeContents(text)
      const box = boxAround(layers[at], words, lineHeight, around)
      if (box) measured.set(layers[at].id, box)
    }
  }
  return measured
}
