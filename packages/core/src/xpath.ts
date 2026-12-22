import type * as FontoxpathModule from 'fontoxpath'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** The layer properties `@*` lists; `@name` reads any other property as well. */
const LISTED_ATTRIBUTES = `
  id name width height x y rotation visible locked opacity blendMode cornerRadius strokeWeight
  text fontFamily fontSize fontWeight lineHeight letterSpacing textDirection
  layoutMode layoutDirection itemSpacing paddingTop paddingRight paddingBottom paddingLeft
`
  .trim()
  .split(/\s+/)

/** A property as an attribute has it, or null for one that the layer does not have or set. */
function attributeText(layer: SceneNode, name: string): string | null {
  const value: unknown = Reflect.get(layer, name)
  if (value === null || typeof value === 'object') return value && JSON.stringify(value)
  return value === undefined ? null : String(value)
}

class LayerAttribute {
  readonly nodeType = 2
  readonly namespaceURI = null
  readonly prefix = null
  readonly nodeName: string
  readonly localName: string

  constructor(
    readonly ownerElement: LayerElement,
    readonly name: string,
    readonly value: string
  ) {
    this.nodeName = name
    this.localName = name
  }
}

/** A layer as an XPath engine sees it: an element named after its type. Built as it is visited. */
class LayerElement {
  readonly nodeType = 1
  readonly namespaceURI = null
  readonly prefix = null
  readonly nodeName: string
  readonly localName: string
  #children?: LayerElement[]

  constructor(
    readonly graph: SceneGraph,
    readonly layer: SceneNode,
    readonly parent: LayerElement | PageDocument | null = null
  ) {
    this.nodeName = layer.type
    this.localName = layer.type
  }

  get children(): LayerElement[] {
    this.#children ??= this.graph
      .getChildren(this.layer.id)
      .map((child) => new LayerElement(this.graph, child, this))
    return this.#children
  }

  attributes(): LayerAttribute[] {
    return LISTED_ATTRIBUTES.flatMap((name) => {
      const text = attributeText(this.layer, name)
      return text === null ? [] : new LayerAttribute(this, name, text)
    })
  }
}

/** One page as a document of its own, with the page as its root element. */
class PageDocument {
  readonly nodeType = 9
  readonly nodeName = '#document'
  readonly parent = null
  readonly children: LayerElement[]

  constructor(graph: SceneGraph, page: SceneNode) {
    this.children = [new LayerElement(graph, page, this)]
  }
}

type LayerDOMNode = LayerElement | PageDocument

function sibling(node: LayerDOMNode, offset: 1 | -1): LayerElement | null {
  if (!(node instanceof LayerElement) || !node.parent) return null
  return node.parent.children[node.parent.children.indexOf(node) + offset] ?? null
}

/** How the engine walks layers, in place of the DOM it is made for. */
const LAYER_DOM = {
  getParentNode: (node: LayerDOMNode) => node.parent,
  getChildNodes: (node: LayerDOMNode) => node.children,
  getFirstChild: (node: LayerDOMNode) => node.children.at(0) ?? null,
  getLastChild: (node: LayerDOMNode) => node.children.at(-1) ?? null,
  getNextSibling: (node: LayerDOMNode) => sibling(node, 1),
  getPreviousSibling: (node: LayerDOMNode) => sibling(node, -1),
  getAllAttributes: (node: LayerDOMNode) => (node instanceof LayerElement ? node.attributes() : []),
  getAttribute: (node: LayerDOMNode, name: string) =>
    node instanceof LayerElement ? attributeText(node.layer, name) : null,
  getData: (attribute: LayerAttribute) => attribute.value
}

type XPathEngine = Pick<typeof FontoxpathModule, 'evaluateXPathToNodes' | 'evaluateXPathToBoolean'>

/** The engine, a CommonJS module: under Node, all that it exports is on `default`. */
async function loadEngine(): Promise<XPathEngine> {
  const module: XPathEngine & { default?: XPathEngine } = await import('fontoxpath')
  return module.default ?? module
}

export interface XPathQueryOptions {
  /** How many layers to return at most, 1,000 unless set. */
  limit?: number
  /** The name of the only page to look in. */
  page?: string
}

/** The layers an XPath selects, page after page; the pages themselves are left out. */
export async function queryByXPath(
  graph: SceneGraph,
  selector: string,
  { limit = 1000, page: pageName }: XPathQueryOptions = {}
): Promise<SceneNode[]> {
  const pages = graph.getPages().filter(({ name }) => !pageName || name === pageName)
  if (pages.length === 0) return []

  const { evaluateXPathToNodes } = await loadEngine()
  const found: SceneNode[] = []
  for (const page of pages) {
    if (found.length >= limit) break
    const selected = evaluateXPathToNodes(
      selector,
      new PageDocument(graph, page),
      LAYER_DOM as unknown as FontoxpathModule.IDomFacade
    )
    for (const node of selected) {
      if (!(node instanceof LayerElement))
        throw new Error('The XPath must select layers, not their attributes or the page document')
      if (node.layer.type !== 'CANVAS') found.push(node.layer)
    }
  }
  return found.slice(0, limit)
}

/** Whether a layer passes an XPath condition, such as `@width > 100`; one that is wrong fails. */
export async function matchByXPath(
  graph: SceneGraph,
  condition: string,
  layer: SceneNode
): Promise<boolean> {
  const { evaluateXPathToBoolean } = await loadEngine()
  try {
    return evaluateXPathToBoolean(
      `self::*[${condition}]`,
      new LayerElement(graph, layer),
      LAYER_DOM as unknown as FontoxpathModule.IDomFacade
    )
  } catch {
    return false
  }
}

/**
 * An XPath that finds one layer again from its page: a step for each layer on the way down, by
 * name, or by place where a sibling of the same type has the same name. Null for a page.
 */
export function nodeToXPath(graph: SceneGraph, nodeId: string): string | null {
  const steps: string[] = []
  for (
    let layer = graph.getNode(nodeId);
    layer && layer.type !== 'CANVAS';
    layer = layer.parentId ? graph.getNode(layer.parentId) : undefined
  )
    steps.unshift(stepTo(graph, layer))
  return steps.length > 0 ? `//${steps.join('/')}` : null
}

function stepTo(graph: SceneGraph, { id, type, name, parentId }: SceneNode): string {
  const sameType = parentId
    ? graph.getChildren(parentId).filter((child) => child.type === type)
    : []
  const namesakes = sameType.filter((child) => child.name === name)
  return namesakes.length > 1
    ? `${type}[${sameType.findIndex((child) => child.id === id) + 1}]`
    : `${type}[@name=${quote(name)}]`
}

/** Text as an XPath literal. XPath has no escapes, so text with both quotes is put together. */
function quote(text: string): string {
  if (!text.includes("'")) return `'${text}'`
  if (!text.includes('"')) return `"${text}"`
  return `concat('${text.replaceAll("'", `', "'", '`)}')`
}
