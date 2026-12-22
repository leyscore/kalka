import { compact } from 'es-toolkit/array'

import { jsx, type SyntaxNode } from '@kalka/emit'
import type { SceneGraph } from '@kalka/scene-graph'

import type { DesignDocument, DesignElement, DesignNode } from '../types'
import { styleUtilities } from './html'
import { joinClasses } from './markup-text'
import { layerProjection, type EngineDrawing } from './projection'
import { tidyDesignDocument } from './tidy'

export interface JSXNameOptions {
  /**
   * Names each element's layer in `data-name`: off by default, since the names are the
   * designer's and the developer's code does not need them.
   */
  layerNames?: boolean
}

type LayerJSXOptions = JSXNameOptions & EngineDrawing

/** Printed JSX, and the layers behind its elements in the order those open. */
interface PrintedJSX {
  code: string
  /** The id of each element's layer, or null where none is behind it. */
  layerIds: (string | null)[]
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

/** Pieces of code one after the other, a blank line apart. */
const asBlocks = (pieces: string[]) => compact(pieces).join('\n\n')

function printDocument(document: DesignDocument, options: JSXNameOptions): PrintedJSX {
  const printer = new JSXPrinter(document, options)
  const { children } = tidyDesignDocument(document, { shorthands: false })
  const code = asBlocks(children.map((node) => jsx.printJSX(printer.print(node))))
  return { code, layerIds: printer.layerIds }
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
  { vectorElement, ...names }: LayerJSXOptions = {}
): PrintedJSX {
  const project = layerProjection(graph, { includeSourceIds: false, vectorElement })
  const printed = nodeIds.map((id) => printDocument(project(id), names))
  return {
    code: asBlocks(printed.map((it) => it.code)),
    layerIds: printed.flatMap((it) => it.layerIds)
  }
}

/** Tailwind JSX for scene nodes, separated by blank lines. */
export const sceneNodesToTailwindJSX = (
  ...printing: Parameters<typeof sceneNodesToTailwindJSXWithLayers>
): string => sceneNodesToTailwindJSXWithLayers(...printing).code
