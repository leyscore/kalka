import { uniq } from 'es-toolkit/array'
import { mapValues } from 'es-toolkit/object'
import { parse, type DefaultTreeAdapterTypes } from 'parse5'

import { SOURCE_ID_ATTR } from '../tidy/attributes'
import type { ChosenValue, ProjectElement, ProjectNode, ProjectValue } from './types'

type ParsedNode = DefaultTreeAdapterTypes.ChildNode
type ParsedElement = DefaultTreeAdapterTypes.Element

/** A page read into nodes, before anything is shared with another. */
export interface PageNodes {
  html: Record<string, string>
  body: Record<string, string>
  head: ProjectNode[]
  content: ProjectNode[]
}

const isElement = (node: ParsedNode): node is ParsedElement => 'tagName' in node

function attributesOf({ attrs }: ParsedElement): Record<string, string> {
  const named = attrs.map(({ prefix, name, value }) => [prefix ? `${prefix}:${name}` : name, value])
  return Object.fromEntries(named)
}

function read(node: ParsedNode): ProjectNode[] {
  if (isElement(node)) {
    const { [SOURCE_ID_ATTR]: layer, ...attributes } = attributesOf(node)
    // What a template holds is a document of its own.
    const held = 'content' in node ? node.content.childNodes : node.childNodes
    const element: ProjectElement = {
      type: 'element',
      tag: node.tagName,
      attributes,
      children: held.flatMap(read)
    }
    if (layer) element.layer = layer
    return [element]
  }
  if ('value' in node) return [{ type: 'text', text: node.value }]
  return 'data' in node ? [{ type: 'comment', text: node.data }] : []
}

/** Reads a page as a browser does: every tag it leaves open is closed, and what it adds is there. */
export function readPage(code: string): PageNodes {
  const document = parse(code, { scriptingEnabled: false })
  const root = document.childNodes.filter(isElement).find(({ tagName }) => tagName === 'html')
  const part = (name: string) =>
    root?.childNodes.filter(isElement).find(({ tagName }) => tagName === name)
  const [head, body] = [part('head'), part('body')]
  const { [SOURCE_ID_ATTR]: _root, ...html } = root ? attributesOf(root) : {}
  const { [SOURCE_ID_ATTR]: _body, ...bodyAttributes } = body ? attributesOf(body) : {}
  return {
    html,
    body: bodyAttributes,
    head: head?.childNodes.flatMap(read) ?? [],
    content: body?.childNodes.flatMap(read) ?? []
  }
}

export const isBlank = (node: ProjectNode) =>
  node.type === 'text' && !/[^ \t\n\f\r]/.test(node.text)

/** The markup lists right inside a node. */
export function childLists(node: ProjectNode): ProjectNode[][] {
  if (node.type === 'element') return [node.children]
  return node.type === 'use' ? Object.values(node.content) : []
}

/** Every node in some lists, a parent before what it holds. */
export function* everyNode(nodes: readonly ProjectNode[]): Generator<ProjectNode> {
  for (const node of nodes) {
    yield node
    for (const list of childLists(node)) yield* everyNode(list)
  }
}

/** The components that some markup uses, by name and in order. */
export const componentsIn = (nodes: readonly ProjectNode[]): string[] =>
  uniq(
    [...everyNode(nodes)].flatMap((node) => (node.type === 'use' ? node.component : []))
  ).toSorted()

export function countElements(nodes: readonly ProjectNode[]): number {
  let count = 0
  for (const { type } of everyNode(nodes)) if (type === 'element' || type === 'use') count++
  return count
}

/** An attribute's value when it is words, and nothing when a prop decides. */
export const plainValue = (value: ProjectValue | undefined): string | undefined =>
  typeof value === 'string' ? value : undefined

/** Whether a prop chooses the value. */
export const isChosen = (value: ProjectValue): value is ChosenValue =>
  typeof value !== 'string' && 'by' in value

/** What an element has for an attribute, if it has it. */
export const attributeOf = ({ attributes }: ProjectElement, name: string) =>
  Object.hasOwn(attributes, name) ? attributes[name] : undefined

/** Takes the ids of layers off, once nothing goes by them any more. */
export function withoutLayers(node: ProjectNode): ProjectNode {
  if (node.type === 'element') {
    const { layer: _layer, ...element } = node
    return { ...element, children: node.children.map(withoutLayers) }
  }
  if (node.type !== 'use') return node
  return { ...node, content: mapValues(node.content, (nodes) => nodes.map(withoutLayers)) }
}
