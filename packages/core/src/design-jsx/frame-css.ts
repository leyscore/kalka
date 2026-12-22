import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { hugs, isInheritedProperty, sizeInsideBorder } from '@kalka/scene-graph/css-model'

import type { RenderPlacement } from './placement'

/**
 * What HTML written into a layer takes from it, so a section written after its page reads as it
 * would nested in the page's own HTML: the page's stylesheet, its text styles, and the room it has
 * there.
 */

/** A size relative to its own layer's font, which the layer that inherits it does not have. */
const RELATIVE_TO_FONT = /[\d.](?:em|%)/

/** The stylesheets layers were written with in this session, by the layer each one wrote. */
const sheets = new WeakMap<SceneGraph, Map<string, string>>()

export function rememberFrameSheet(graph: SceneGraph, layerId: string, css: string): void {
  if (!css.trim()) return
  const known = sheets.get(graph) ?? new Map<string, string>()
  sheets.set(graph, known.set(layerId, css))
}

/** A layer and the layers it is in, the outermost first, up to its page. */
function lineage(graph: SceneGraph, layerId: string): SceneNode[] {
  const layers: SceneNode[] = []
  let node = graph.getNode(layerId)
  while (node && node.type !== 'CANVAS') {
    layers.unshift(node)
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  }
  return layers
}

/**
 * The stylesheets of the page a layer is in, in the order its HTML was written: as in a browser,
 * a section's rules reach the sections written after it.
 */
export function frameSheet(graph: SceneGraph, parentId: string): string {
  const known = sheets.get(graph)
  const root = lineage(graph, parentId).at(0)
  if (!known || !root) return ''
  return [...known]
    .flatMap(([layerId, css]) => (lineage(graph, layerId).at(0)?.id === root.id ? css : []))
    .join('\n')
}

/** Whether a layer of the page `layerId` is in has the class `name`. */
export function pageUsesClass(graph: SceneGraph, layerId: string, name: string): boolean {
  const root = lineage(graph, layerId).at(0)
  return (
    root !== undefined &&
    (root.htmlClasses.includes(name) ||
      graph.flattenTree(root.id).some(({ node }) => node.htmlClasses.includes(name)))
  )
}

/** The text styles HTML written into a layer inherits; its variables come as a `:root` rule. */
function inheritedStyle(graph: SceneGraph, parentId: string): Record<string, string> {
  const inherited: Record<string, string> = {}
  for (const layer of lineage(graph, parentId))
    for (const [property, value] of Object.entries(layer.style)) {
      if (property.startsWith('--') || !isInheritedProperty(property)) continue
      if (RELATIVE_TO_FONT.test(value)) continue
      // Set again, a property comes last, so a nearer `font` resets what a farther frame gave.
      Reflect.deleteProperty(inherited, property)
      inherited[property] = value
    }
  return inherited
}

const COLUMN = { display: 'flex', 'flex-direction': 'column' }

const ALIGN_ITEMS: Partial<Record<SceneNode['counterAxisAlign'], string>> = {
  CENTER: 'center',
  MAX: 'flex-end'
}

/** The width a layer leaves its content, or null when the content gives the layer its width. */
function innerWidth(parent: SceneNode): number | null {
  if (hugs(parent, 'width')) return null
  let width = sizeInsideBorder(parent, 'width')
  if (parent.layoutMode !== 'NONE') width -= parent.paddingLeft + parent.paddingRight
  return width > 1 ? width : null
}

/** The room new content has: its placeholder's, or what its parent's layout would give it. */
function room(graph: SceneGraph, parent: SceneNode, replaceId?: string): Record<string, string> {
  const replaced = replaceId ? graph.getNode(replaceId) : undefined
  if (replaced?.childIds.length === 0 && replaced.type === 'FRAME' && replaced.width > 1) {
    // Its own margins stay inside it, as they will in the frame. Where nothing moves to make room
    // for a section, it fills its placeholder's height, as a grid's cells and a row's items do.
    const fills = parent.layoutMode !== 'VERTICAL' && parent.counterAxisAlign === 'MIN'
    const place = { ...(fills ? { display: 'grid' } : COLUMN), width: `${replaced.width}px` }
    return replaced.height > 1 ? { ...place, height: `${replaced.height}px` } : place
  }
  const width = innerWidth(parent)
  if (width === null) return {}
  const style: Record<string, string> = { width: `${width}px` }
  if (parent.layoutMode !== 'HORIZONTAL' && parent.layoutMode !== 'VERTICAL') return style
  return {
    ...style,
    display: 'flex',
    'flex-direction': parent.layoutMode === 'VERTICAL' ? 'column' : 'row',
    'align-items': ALIGN_ITEMS[parent.counterAxisAlign] ?? 'stretch'
  }
}

export interface FrameContainer {
  width: number
  height: number
  style: Record<string, string>
}

/** The box HTML written at `placement` is laid out in; none on the page itself. */
export function frameContainer(
  graph: SceneGraph,
  { parentId, replaceId }: Pick<RenderPlacement, 'parentId' | 'replaceId'>
): FrameContainer | undefined {
  const parent = graph.getNode(parentId)
  if (!parent || parent.type === 'CANVAS') return undefined
  return {
    width: sizeInsideBorder(parent, 'width'),
    height: sizeInsideBorder(parent, 'height'),
    style: { ...inheritedStyle(graph, parentId), ...room(graph, parent, replaceId) }
  }
}
