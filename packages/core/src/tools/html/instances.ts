import { compact } from 'es-toolkit/array'

import {
  editWritten,
  readingWritten,
  writtenArtboard,
  writtenSource,
  type CSSDeclarations,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { writeStructure } from '#core/editor/history/written/structure'
import type { FigmaAPI } from '#core/figma-api'

/**
 * Components in written HTML: `<kalka-instance component="Button">` (a component's id or name)
 * stands for an instance of that component, so a section is composed from the design system's
 * parts rather than drawing copies that drift. The tag is written as a placeholder of the
 * component's size, then each placeholder is swapped for a real instance.
 */

const INSTANCE_TAG = /<kalka-instance\b([^>]*?)(?:\/>|>([\s\S]*?)<\/kalka-instance>)/gi
const PLACEHOLDER_PREFIX = 'kalka-instance-'

function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attributes)
  return match ? (match[1] ?? match[2]) : undefined
}

function findComponent(graph: SceneGraph, reference: string): SceneNode | undefined {
  const byId = graph.getNode(reference)
  if (byId?.type === 'COMPONENT') return byId
  const wanted = reference.trim().toLowerCase()
  return graph.nodesOfType('COMPONENT').find((node) => node.name.trim().toLowerCase() === wanted)
}

/** An instance to make: of which component, and the CSS its tag asks for. */
interface AskedInstance {
  componentId: string
  style: string
}

export interface InstancePlaceholders {
  html: string
  /** The instance each placeholder stands for, by its name. */
  asked: Map<string, AskedInstance>
  /** Components the HTML names that the document does not have. */
  missing: string[]
}

/** The HTML with each component tag as a placeholder of the component's size. */
export function instancePlaceholders(graph: SceneGraph, html: string): InstancePlaceholders {
  const asked = new Map<string, AskedInstance>()
  const missing: string[] = []
  const replaced = html.replace(INSTANCE_TAG, (_tag, attributes: string) => {
    const reference = attribute(attributes, 'component') ?? ''
    const component = findComponent(graph, reference)
    if (!component) {
      missing.push(reference)
      return ''
    }
    const name = `${PLACEHOLDER_PREFIX}${asked.size + 1}`
    const style = attribute(attributes, 'style') ?? ''
    asked.set(name, { componentId: component.id, style })
    return `<div id="${name}" style="width: ${component.width}px; height: ${component.height}px; flex-shrink: 0; ${style}"></div>`
  })
  return { html: replaced, asked, missing }
}

/** Whether the HTML is one component and nothing around it, so no page is written. */
export function isOnlyInstance({ html, asked }: InstancePlaceholders): boolean {
  return asked.size === 1 && /^\s*<div id="kalka-instance-1"[^>]*><\/div>\s*$/.test(html)
}

/** An instance made, and the element of the placeholder it was made for. */
interface MadeInstance {
  id: string
  placeholder: string
  element: number | null
  style: string
}

/**
 * The name of the placeholder a layer is. One written over a layer keeps the name of that layer,
 * and then its element in the page's code says it.
 */
function placeholderName(node: SceneNode, artboard: SceneNode | null): string | undefined {
  if (node.name.startsWith(PLACEHOLDER_PREFIX)) return node.name
  if (!artboard?.written || node.writtenElement === null || node.childIds.length > 0)
    return undefined
  return writtenSource(artboard.written)?.element(node.writtenElement)?.attributes?.id
}

/** Swaps one placeholder for the instance it stands for, in its place and as large. */
function swap(
  figma: FigmaAPI,
  node: SceneNode,
  parent: SceneNode,
  { componentId, style }: AskedInstance
): MadeInstance | null {
  const { graph } = figma
  const component = graph.getNode(componentId)
  const instance = graph.createInstance(componentId, parent.id, {
    x: node.x,
    y: node.y,
    layoutPositioning: node.layoutPositioning
  })
  if (!instance || !component) return null
  graph.insertChildAt(instance.id, parent.id, parent.childIds.indexOf(node.id))
  const { width, height, layoutGrow, layoutAlignSelf, writtenElement } = node
  const isSized =
    Math.round(width) !== Math.round(component.width) ||
    Math.round(height) !== Math.round(component.height)
  if (isSized) figma.getNodeById(instance.id)?.resize(width, height)
  graph.updateNode(instance.id, { layoutGrow, layoutAlignSelf })
  graph.deleteNode(node.id)
  return { id: instance.id, placeholder: node.id, element: writtenElement, style }
}

/** Has the code of a page say its instances where it had their placeholders. */
function writeInstances(
  graph: SceneGraph,
  artboard: SceneNode,
  made: readonly MadeInstance[],
  cssOf: (style: string) => CSSDeclarations
): void {
  if (!artboard.written) return
  let given: ReadonlyMap<string, number | null> = new Map()
  const written = editWritten(artboard.written, (source) => {
    const changes = {
      gone: new Set(made.flatMap(({ element }) => element ?? [])),
      arrived: new Set(
        made.flatMap(({ id }) => [id, ...graph.flattenTree(id).map(({ node }) => node.id)])
      ),
      moved: new Map(),
      placed: new Map(made.map(({ id, style }) => [id, { 'flex-shrink': '0', ...cssOf(style) }]))
    }
    given = writeStructure(graph, source, artboard, changes, new Map())
  })
  for (const [id, writtenElement] of given) graph.updateNode(id, { writtenElement })
  graph.updateNode(artboard.id, { written })
}

/**
 * Swaps the placeholders under `roots` for instances, in the code of their page too when it is
 * kept. Returns the instance each placeholder became, by its id.
 */
export async function swapInstancePlaceholders(
  figma: FigmaAPI,
  roots: readonly string[],
  asked: ReadonlyMap<string, AskedInstance>
): Promise<ReadonlyMap<string, string>> {
  const { graph } = figma
  const root = roots.length > 0 ? graph.getNode(roots[0]) : undefined
  if (asked.size === 0 || !root) return new Map()
  const { parseStyleDeclarations } = await import('@kalka/dom-css/import')
  const layers = roots.flatMap((id) => [
    ...compact([graph.getNode(id)]),
    ...graph.flattenTree(id).map(({ node }) => node)
  ])
  const around = writtenArtboard(graph, root)
  // Layers their page's code refused have no element: an edit writes them there with the rest.
  const artboard = root.id === around?.id || root.writtenElement !== null ? around : null
  const made: MadeInstance[] = []
  const swapAll = () => {
    for (const node of layers) {
      const wanted = asked.get(placeholderName(node, artboard) ?? '')
      const parent = node.parentId ? graph.getNode(node.parentId) : undefined
      const instance = wanted && parent && swap(figma, node, parent, wanted)
      if (instance) made.push(instance)
    }
    if (artboard) writeInstances(graph, artboard, made, parseStyleDeclarations)
  }
  // The page's code is written here, with the CSS each tag asked for, so no edit is to do it.
  if (artboard) readingWritten(graph, swapAll)
  else swapAll()
  return new Map(made.map(({ id, placeholder }) => [placeholder, id]))
}
