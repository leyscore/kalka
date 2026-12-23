import * as esrap from 'esrap'
import tsx from 'esrap/languages/tsx'

import { mapChildren, type SyntaxNode } from './tree'

const INDENT = '  '

// --- Values ---

export function literal(value: string | number | boolean): SyntaxNode {
  return { type: 'Literal', value }
}

/** `{expression}`, as an attribute's value or among children. */
export function container(expression: SyntaxNode): SyntaxNode {
  return { type: 'JSXExpressionContainer', expression }
}

/** `{`…`}`: text among children that keeps its line breaks in the source. */
export function template(text: string): SyntaxNode {
  const raw = text.replaceAll(/[\\`]|\$(?=\{)/g, String.raw`\$&`)
  const quasi: SyntaxNode = {
    type: 'TemplateElement',
    tail: true,
    value: { raw, cooked: text }
  }
  return container({ type: 'TemplateLiteral', expressions: [], quasis: [quasi] })
}

/** Text printed exactly as given, for the line breaks and indents between children. */
export function whitespace(value: string): SyntaxNode {
  return { type: 'JSXText', raw: value, value }
}

/**
 * JSX reads an attribute's quoted string its own way: it ends at the next `"`, `&` starts an
 * entity, and a backslash is only a backslash, so what the printer escapes would read back as
 * something else. A value with none of those is safe between quotes.
 */
const CHANGED_IN_QUOTES = /["&\\\r\n]/

/** A string attribute value, in quotes when JSX reads it back unchanged and in braces if not. */
export function stringValue(value: string): SyntaxNode {
  const string = literal(value)
  return CHANGED_IN_QUOTES.test(value) ? container(string) : string
}

/** Between tags, braces and angle brackets are syntax and `&` starts an entity. */
const CHANGED_IN_TEXT = /[{}<>&\r\n]/

/** Text content, as bare text when JSX keeps every character of it, spaces at its ends included. */
export function text(value: string): SyntaxNode {
  const padded = value !== value.trim()
  const kept = value !== '' && !padded && !CHANGED_IN_TEXT.test(value)
  return kept ? whitespace(value) : container(literal(value))
}

/** A string between quotes as it is, for one JSX reads back unchanged though it has backslashes. */
export const quoted = (value: string): SyntaxNode => ({ ...literal(value), raw: `"${value}"` })

// --- Elements ---

export function identifier(name: string): SyntaxNode {
  return { type: 'JSXIdentifier', name }
}

/** The name an element is written with, `Switch.Root` being `Root` of the `Switch` namespace. */
function elementName(tag: string): SyntaxNode {
  return tag
    .split('.')
    .map(identifier)
    .reduce((object, property) => ({ type: 'JSXMemberExpression', object, property }))
}

/** `name={value}`, or the name alone, which JSX reads as `true`, for a null value. */
export function attribute(name: string, value: SyntaxNode | null): SyntaxNode {
  return { type: 'JSXAttribute', name: identifier(name), value }
}

/** `{...argument}` among attributes: each of the object's properties as one. */
export function spread(argument: SyntaxNode): SyntaxNode {
  return { type: 'JSXSpreadAttribute', argument }
}

/** Gives each child a line of its own; JSX ignores whitespace that holds a line break. */
function onOwnLines(nodes: SyntaxNode[], depth: number): SyntaxNode[] {
  if (nodes.length === 0) return []
  const lineAt = (level: number) => whitespace(`\n${INDENT.repeat(level)}`)
  const lines = nodes.flatMap((node) => [lineAt(depth + 1), node])
  return [...lines, lineAt(depth)]
}

/**
 * How an element's children are laid out: each on a line of its own, for an element indented
 * that many levels, or `inline`, on the element's line, as a lone text child wants.
 */
export type ChildLayout = number | 'inline'

/** An element, which closes itself when it has no children. */
export function element(
  tag: string,
  attributes: SyntaxNode[],
  nodes: SyntaxNode[],
  layout: ChildLayout
): SyntaxNode {
  const name = elementName(tag)
  const selfClosing = nodes.length === 0
  return {
    type: 'JSXElement',
    openingElement: { type: 'JSXOpeningElement', name, attributes, selfClosing },
    children: layout === 'inline' ? nodes : onOwnLines(nodes, layout),
    closingElement: selfClosing ? null : { type: 'JSXClosingElement', name }
  }
}

/** Children side by side in `<>…</>`, on lines of their own as an element's are. */
export function fragment(nodes: SyntaxNode[], depth: number): SyntaxNode {
  return {
    type: 'JSXFragment',
    openingFragment: { type: 'JSXOpeningFragment' },
    children: onOwnLines(nodes, depth),
    closingFragment: { type: 'JSXClosingFragment' }
  }
}

// --- Printing ---

/** Prints with `"` around every string, the way JSX attributes are usually written. */
export function printJSX(node: SyntaxNode): string {
  return esrap.print(node, tsx({ quotes: 'double' }), { indent: INDENT }).code
}

/**
 * Drops how strings were spelled in the source they were parsed from. The printer repeats that
 * spelling when it has it, which would mix a template's quotes with the ones it picks itself.
 */
function respelled(node: SyntaxNode): SyntaxNode {
  const copy = mapChildren(node, respelled)
  if (copy.type === 'Literal' && typeof copy.value === 'string') delete copy.raw
  return copy
}

/** A whole TSX module: a filled `es` template with JSX from here in it, its quotes all alike. */
export function printModule(module: SyntaxNode): string {
  return printJSX(respelled(module))
}
