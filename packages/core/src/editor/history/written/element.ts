import type { HTMLRoom, HTMLSource } from '@kalka/engine'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { borderInset } from '@kalka/scene-graph/css-model'

const ATTRIBUTE = /\s+([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y

/** What the `style` attribute of an element says; nothing for one that has none, or a text. */
export function inlineStyleOf(source: HTMLSource, id: number): string {
  const markup = source.marked(id, 'data-element')
  ATTRIBUTE.lastIndex = /^<[^\s>/]+/.exec(markup)?.[0].length ?? markup.length
  for (let found = ATTRIBUTE.exec(markup); found; found = ATTRIBUTE.exec(markup)) {
    const [, name, double, single, bare] = found
    if (name.toLowerCase() === 'style') return [double, single, bare].find(Boolean) ?? ''
  }
  return ''
}

/** The element to style for `id`: itself, or one put around it when it is a text. */
export function styleable(source: HTMLSource, id: number): number {
  const known = new Map(source.outline().map((node) => [node.id, node.kind]))
  if (known.get(id) !== 'text' || source.edit({ op: 'wrap', id })) return id
  return source.outline().find((node) => !known.has(node.id) && node.kind === 'element')?.id ?? id
}

/** How wide the window of a page is, and the inside of each element around a layer. */
export function roomAround(graph: SceneGraph, artboard: SceneNode, layer: SceneNode): HTMLRoom {
  const boxes: Array<[number, number]> = []
  for (let at = layer; at.id !== artboard.id && at.parentId;) {
    const around = graph.getNode(at.parentId)
    if (!around) break
    const { writtenElement, width, paddingLeft, paddingRight } = around
    const borders = borderInset(around, 'left') + borderInset(around, 'right')
    if (writtenElement !== null)
      boxes.push([writtenElement, width - paddingLeft - paddingRight - borders])
    at = around
  }
  return { width: artboard.width, boxes }
}
