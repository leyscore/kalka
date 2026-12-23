import { compact } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'
import { camelCase } from 'es-toolkit/string'

import { es, jsx, type SyntaxNode } from '@kalka/emit'
import type { SceneGraph } from '@kalka/scene-graph'

import { parseStyleDeclarations } from '../import/declarations'
import type { DesignDocument, DesignElement, DesignNode } from '../types'
import { isFlag, joinClasses } from './markup-text'
import { prettyCSS } from './pretty'
import { layerProjection, type EngineDrawing } from './projection'
import { tidyDesignDocument } from './tidy'
import { writtenLayerDocument } from './utilities/layer'
import { styleUtilities } from './utilities/names'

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

/** The attributes of HTML that are several words, which React writes in camel case. */
const CAMEL = new Map(
  (
    'accessKey allowFullScreen autoCapitalize autoComplete autoFocus autoPlay cellPadding ' +
    'cellSpacing charSet colSpan contentEditable crossOrigin dateTime encType enterKeyHint ' +
    'fetchPriority formAction formEncType formMethod formNoValidate formTarget frameBorder ' +
    'hrefLang inputMode itemProp itemScope itemType marginHeight marginWidth maxLength minLength ' +
    'noValidate playsInline popoverTarget popoverTargetAction readOnly referrerPolicy rowSpan ' +
    'spellCheck srcDoc srcLang srcSet tabIndex useMap'
  )
    .split(' ')
    .map((name) => [name.toLowerCase(), name])
)

/** What a control starts with, which React only leaves to the reader under another name. */
function startingName(tag: string, name: string): string {
  if (name === 'checked') return 'defaultChecked'
  return name === 'value' && ['input', 'textarea', 'select'].includes(tag) ? 'defaultValue' : name
}

/** The CSS of a `style` attribute as the object React takes. */
function styleObject(css: string): SyntaxNode {
  const said = Object.entries(parseStyleDeclarations(css))
  return jsx.container(
    es.object(
      said.map(([name, value]) => [
        name.startsWith('--') ? name : camelCase(name),
        es.string(value)
      ])
    )
  )
}

/** An attribute as React spells it: `fill-rule` in camel case, but not data and ARIA ones. */
const reactName = (name: string) =>
  REACT_NAMES.get(name) ??
  CAMEL.get(name) ??
  (/^(data|aria)-/.test(name)
    ? name
    : name.replaceAll(/[-:]([a-z])/g, (_, letter: string) => letter.toUpperCase()))

const wordsIn = (node: DesignNode): string =>
  node.type === 'text' ? node.text : node.children.map(wordsIn).join('')

/** React has a `<select>` and a `<textarea>` start with a value rather than with what they hold. */
function withStartingValues(node: DesignNode): DesignNode {
  if (node.type === 'text') return node
  const children = node.children.map(withStartingValues)
  if (node.tagName === 'textarea' && children.length > 0) {
    // The new line that opens a text field is not part of what it says.
    const value = children.map(wordsIn).join('').replace(/^\n/, '')
    return { ...node, attrs: { ...node.attrs, value }, children: [] }
  }
  if (node.tagName !== 'select') return { ...node, children }
  let value: string | undefined
  const unselected = (option: DesignNode): DesignNode => {
    if (option.type === 'text') return option
    const attrs = omit(option.attrs, ['selected'])
    if ('selected' in option.attrs) value = 'value' in attrs ? attrs.value : wordsIn(option).trim()
    return { ...option, attrs, children: option.children.map(unselected) }
  }
  const options = children.map(unselected)
  const attrs =
    value === undefined || 'multiple' in node.attrs ? node.attrs : { ...node.attrs, value }
  return { ...node, attrs, children: 'multiple' in node.attrs ? children : options }
}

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
    const className = joinClasses(
      classes,
      styleUtilities(element.inlineStyle ?? {}, this.#themeVariables).join(' ')
    )
    const written = Object.entries(attrs)
    if (layer?.name && layer.name !== layer.type) written.unshift(['data-name', layer.name])
    if (className) written.push(['class', className])
    return written.map(([name, value]) => this.#attribute(element.tagName, name, value))
  }

  #attribute(tag: string, name: string, value: string): SyntaxNode {
    if (name === 'style') return jsx.attribute(name, styleObject(value))
    // The classes stay as Tailwind reads them in the source, where `\\_` would be another one.
    const isPlain = name === 'class' && !/["\r\n]|&#?\w+;/.test(value)
    if (isPlain) return jsx.attribute('className', jsx.quoted(value))
    // `popover` says which kind it is, where React takes a flag alone for `true`.
    const said = value === '' && name !== 'popover' && isFlag(name) ? null : jsx.stringValue(value)
    return jsx.attribute(reactName(startingName(tag, name)), said)
  }

  /** A stylesheet on lines of its own, in a template that keeps them. */
  #sheet(node: DesignElement): SyntaxNode {
    this.layerIds.push(null)
    return jsx.element(
      'style',
      [],
      [jsx.template(`\n${prettyCSS(wordsIn(node)).trim()}\n`)],
      'inline'
    )
  }

  print(node: DesignNode, depth = 0): SyntaxNode {
    if (node.type === 'text') return jsx.text(node.text)
    if (node.tagName === 'style') return this.#sheet(node)
    const { sourceSceneNode: layer, children } = node
    this.layerIds.push(node.sourceSceneNodeId ?? layer?.id ?? null)
    // Text without a tag of its own is a paragraph, whose margins Tailwind's preflight removes.
    const tag = layer?.type === 'TEXT' && !layer.htmlTag ? 'p' : node.tagName
    return jsx.element(
      tag,
      this.#attributes(node),
      children.map((child) => this.print(child, depth + 1)),
      // An element with nothing but text fits on one line.
      children.length === 1 && children[0].type === 'text' ? 'inline' : depth
    )
  }
}

/** Pieces of code one after the other, a blank line apart. */
const asBlocks = (pieces: string[]) => compact(pieces).join('\n\n')

function printNodes(
  document: DesignDocument,
  { children }: DesignDocument,
  options: JSXNameOptions
): PrintedJSX {
  const printer = new JSXPrinter(document, options)
  const code = asBlocks(children.map((node) => jsx.printJSX(printer.print(node))))
  return { code, layerIds: printer.layerIds }
}

const printDocument = (document: DesignDocument, options: JSXNameOptions): PrintedJSX =>
  printNodes(document, tidyDesignDocument(document, { shorthands: false }), options)

/** The code of a page as someone wrote it is not tidied: each of its elements is there for a reason. */
function printWritten(page: DesignDocument, options: JSXNameOptions): PrintedJSX {
  const children = page.children.map(withStartingValues)
  return printNodes(page, { ...page, children }, options)
}

export const designDocumentToTailwindJSX = (
  document: DesignDocument,
  options: JSXNameOptions = {}
): string => printDocument(document, options).code

/**
 * The JSX of these layers, and which of them each element draws. Those of a page written as HTML
 * are written from its code, its hovers and its changes by the width of the window as variants.
 */
export function sceneNodesToTailwindJSXWithLayers(
  graph: SceneGraph,
  nodeIds: string[],
  { vectorElement, ...names }: LayerJSXOptions = {}
): PrintedJSX {
  const project = layerProjection(graph, { includeSourceIds: false, vectorElement })
  const printed = nodeIds.map((id) => {
    const page = writtenLayerDocument(graph, id)
    return page ? printWritten(page, names) : printDocument(project(id), names)
  })
  return {
    code: asBlocks(printed.map((it) => it.code)),
    layerIds: printed.flatMap((it) => it.layerIds)
  }
}

/** The JSX of these layers, for who has no use for the link back to them. */
export const sceneNodesToTailwindJSX = (
  ...printing: Parameters<typeof sceneNodesToTailwindJSXWithLayers>
): string => sceneNodesToTailwindJSXWithLayers(...printing).code
