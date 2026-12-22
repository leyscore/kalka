import { jsx, type SyntaxNode } from '@kalka/emit'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { JSXAttributeSource } from '../source/attributes'
import { iconProps } from './icons'
import { LAYER_TAGS, layerProps, PropSheet } from './props'
import { RekaNames } from './reka'
import { ExportSource } from './source'
import { attribute, type JSXProp } from './value'

/** Code for some layers, and which layer each element in it draws. */
export interface DesignJSXWithLayers {
  code: string
  /** A layer id for each element, in the order they open. */
  layerIds: string[]
}

/**
 * A layer on its own, the way design JSX writes it, for an editor that changes the code someone
 * has edited rather than writing it afresh.
 */
export interface DesignJSXElement {
  tag: string
  /** By name, each written out in full: `w={320}`. */
  attributes: Record<string, string>
  /** What a text layer says, as JSX text. Null when it says nothing, and on other layers. */
  text: string | null
  /** The layers inside it that are written as elements, in order. */
  childIds: string[]
}

function written(sheet: PropSheet): SyntaxNode[] {
  return sheet.entries().map(([name, value]) => attribute(name, value))
}

function sheetOf(props: Iterable<JSXProp>): PropSheet {
  const sheet = new PropSheet()
  sheet.add(props)
  return sheet
}

/** Writes layers as elements with their children, noting each layer as its element opens. */
class ElementWriter {
  readonly layerIds: string[] = []
  private readonly reka: RekaNames

  constructor(private readonly source: ExportSource) {
    this.reka = new RekaNames(source.graph)
  }

  /** The code of one layer; empty for one that JSX has no element for. */
  print(layerId: string): string {
    const layer = this.source.graph.getNode(layerId)
    const element = layer && this.write(layer, 0).at(0)
    return element ? jsx.printJSX(element) : ''
  }

  private write(layer: SceneNode, depth: number): SyntaxNode[] {
    this.reka.add(layer)
    if (this.reka.isImplied(layer)) return this.writeChildren(layer, depth)

    const icon = iconProps(this.source.graph, layer)
    const tag = icon ? 'Icon' : (this.reka.tagOf(layer) ?? LAYER_TAGS[layer.type])
    if (!tag) return []
    this.layerIds.push(layer.id)
    if (icon) return [jsx.element(tag, written(sheetOf(icon)), [], depth)]
    // An item only names its component, which is where its layers are written.
    const component = this.reka.itemComponent(layer)
    if (component) return [jsx.element(tag, [attribute('of', component)], [], depth)]

    const sheet = layerProps(this.source, layer)
    sheet.add(this.reka.propsOf(layer))
    if (layer.type !== 'TEXT')
      return [jsx.element(tag, written(sheet), this.writeChildren(layer, depth + 1), depth)]
    const text = layer.text ? [jsx.text(layer.text)] : []
    return [jsx.element(tag, written(sheet), text, depth, true)]
  }

  private writeChildren(layer: SceneNode, depth: number): SyntaxNode[] {
    return this.source.graph.getChildren(layer.id).flatMap((child) => this.write(child, depth))
  }
}

/** An attribute on a single line. Only the space between tokens has line breaks to lose. */
function onOneLine(node: SyntaxNode): string {
  return jsx.printJSX(node).replace(/\s*\n\s*/g, ' ')
}

function attributeSources(graph: SceneGraph, layer: SceneNode): JSXAttributeSource[] {
  return layerProps(new ExportSource(graph), layer)
    .entries()
    .map(([name, value]) => ({ name, source: onOneLine(attribute(name, value)) }))
}

/**
 * The attributes a layer is written with, each on one line, and what a text layer says as
 * `text`. Null for a layer that JSX has no element for.
 */
export function sceneNodeAttributes(
  nodeId: string,
  graph: SceneGraph
): JSXAttributeSource[] | null {
  const layer = graph.getNode(nodeId)
  if (!layer || !LAYER_TAGS[layer.type]) return null
  const attributes = attributeSources(graph, layer)
  if (layer.type === 'TEXT')
    attributes.push({ name: 'text', source: onOneLine(attribute('text', layer.text)) })
  return attributes
}

/** One layer as an element, without the elements inside it. Null when JSX has none for it. */
export function designJSXElement(nodeId: string, graph: SceneGraph): DesignJSXElement | null {
  const layer = graph.getNode(nodeId)
  const tag = layer && LAYER_TAGS[layer.type]
  if (!tag) return null
  const attributes = Object.fromEntries(
    attributeSources(graph, layer).map(({ name, source }) => [name, source])
  )
  if (layer.type === 'TEXT') {
    const text = layer.text ? jsx.printJSX(jsx.text(layer.text)) : null
    return { tag, attributes, text, childIds: [] }
  }
  const children = graph.getChildren(layer.id).filter((child) => LAYER_TAGS[child.type])
  return { tag, attributes, text: null, childIds: children.map((child) => child.id) }
}

/** Writes layers with everything inside them, a blank line apart. */
export function selectionToJSXWithLayers(
  nodeIds: readonly string[],
  graph: SceneGraph
): DesignJSXWithLayers {
  const source = new ExportSource(graph)
  const layerIds: string[] = []
  const elements: string[] = []
  for (const id of nodeIds) {
    // One selected layer may be inside another, where it can be a part of a control.
    const writer = new ElementWriter(source)
    const code = writer.print(id)
    if (code) elements.push(code)
    layerIds.push(...writer.layerIds)
  }
  return { code: elements.join('\n\n'), layerIds }
}

export function selectionToJSX(nodeIds: readonly string[], graph: SceneGraph): string {
  return selectionToJSXWithLayers(nodeIds, graph).code
}

export function sceneNodeToJSX(nodeId: string, graph: SceneGraph): string {
  return selectionToJSX([nodeId], graph)
}
