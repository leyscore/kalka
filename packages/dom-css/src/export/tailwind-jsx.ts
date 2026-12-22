import { jsx, type SyntaxNode } from '@kalka/emit'
import type { SceneGraph } from '@kalka/scene-graph'

import type { DesignDocument, DesignElement, DesignNode } from '../types'
import { styleUtilities } from './html'
import { joinClasses } from './markup-text'
import { sceneNodeToDesignDocument, type SceneGraphToDesignOptions } from './projection'
import { tidyDesignDocument } from './tidy'

export interface JSXNameOptions {
  /**
   * Names each element's layer in `data-name`: off by default, since the names are the
   * designer's and the developer's code does not need them.
   */
  layerNames?: boolean
}

/** The options of a print from layers: also the engine's part, such as drawing vectors as SVG. */
type LayerJSXOptions = JSXNameOptions & Pick<SceneGraphToDesignOptions, 'vectorElement'>

/** Tailwind JSX with the layer behind each element, in the order elements open. */
export interface TailwindJSXWithLayers {
  code: string
  /** One entry per JSX element in pre-order; `null` for an element no layer produced. */
  layerIds: Array<string | null>
}

/** The attributes React names after the DOM property rather than the attribute. */
const REACT_NAMES = new Map([
  ['class', 'className'],
  ['for', 'htmlFor'],
  ['xlink:href', 'xlinkHref']
])

/** An attribute as React spells it: `fill-rule` in camel case, but not data and ARIA ones. */
const reactName = (name: string) =>
  REACT_NAMES.get(name) ??
  (/^(data|aria)-/.test(name)
    ? name
    : name.replaceAll(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()))

/** Prints one document's elements, noting the layer of each as it opens. */
class JSXPrinter {
  readonly layerIds: Array<string | null> = []
  readonly #layerNames: boolean
  readonly #themeVariables: readonly string[]

  constructor({ tokens }: DesignDocument, { layerNames = false }: JSXNameOptions) {
    this.#layerNames = layerNames
    this.#themeVariables = tokens?.themeVariables() ?? []
  }

  #attributes(element: DesignElement): SyntaxNode[] {
    const layer = this.#layerNames ? element.sourceSceneNode : undefined
    const { class: classes, ...attrs } = element.attrs
    const className = joinClasses(classes, styleUtilities(element, this.#themeVariables))
    const written = Object.entries(attrs)
    if (layer?.name && layer.name !== layer.type) written.unshift(['data-name', layer.name])
    if (className) written.push(['class', className])
    return written.map(([name, value]) => jsx.attribute(reactName(name), jsx.stringValue(value)))
  }

  print(node: DesignNode, depth = 0): SyntaxNode {
    if (node.type === 'text') return jsx.text(node.text)
    const { sourceSceneNode: layer, children } = node
    this.layerIds.push(node.sourceSceneNodeId ?? layer?.id ?? null)
    // Text without a tag of its own is a paragraph, whose margins Tailwind's preflight removes.
    const tag = layer?.type === 'TEXT' && !layer.htmlTag ? 'p' : node.tagName
    return jsx.element(
      tag,
      this.#attributes(node),
      children.map((child) => this.print(child, depth + 1)),
      // Words alone stay on the element's line.
      children.length === 1 && children[0].type === 'text' ? 'inline' : depth
    )
  }
}

function printDocument(document: DesignDocument, options: JSXNameOptions): TailwindJSXWithLayers {
  const printer = new JSXPrinter(document, options)
  const tidy = tidyDesignDocument(document, { shorthands: false })
  const blocks = tidy.children.map((node) => jsx.printJSX(printer.print(node)))
  return { code: blocks.join('\n\n'), layerIds: printer.layerIds }
}

/** Print a design document as Tailwind JSX, one top-level element per block. */
export const designDocumentToTailwindJSX = (
  document: DesignDocument,
  options: JSXNameOptions = {}
): string => printDocument(document, options).code

/** Tailwind JSX for scene nodes, separated by blank lines, with the layers its elements draw. */
export function sceneNodesToTailwindJSXWithLayers(
  graph: SceneGraph,
  nodeIds: string[],
  { vectorElement, ...options }: LayerJSXOptions = {}
): TailwindJSXWithLayers {
  const printed = nodeIds
    .map((id) => sceneNodeToDesignDocument(graph, id, { includeSourceIds: false, vectorElement }))
    .map((document) => printDocument(document, options))
    .filter(({ code }) => code !== '')
  return {
    code: printed.map(({ code }) => code).join('\n\n'),
    layerIds: printed.flatMap(({ layerIds }) => layerIds)
  }
}

/** Tailwind JSX for scene nodes, separated by blank lines. */
export const sceneNodesToTailwindJSX = (
  graph: SceneGraph,
  nodeIds: string[],
  options?: LayerJSXOptions
): string => sceneNodesToTailwindJSXWithLayers(graph, nodeIds, options).code
