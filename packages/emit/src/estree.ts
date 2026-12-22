import { tsPlugin } from '@sveltejs/acorn-typescript'
import { Parser } from 'acorn'
import * as esrap from 'esrap'
import typescript from 'esrap/languages/ts'

import { isNode, mapChildren, type SyntaxNode } from './tree'

export { isNode, type SyntaxNode }

/** The module grammar every template is read with: today's ECMAScript plus TypeScript. */
const TypeScriptParser = Parser.extend(tsPlugin())

// --- Reading ---

/** What `parent` holds in `field`, when that is a single node. */
export function child(parent: SyntaxNode | undefined, field: string): SyntaxNode | undefined {
  const held = parent?.[field]
  return isNode(held) ? held : undefined
}

/** The nodes of a list field; holes and anything else that is no node are passed over. */
export function children(parent: SyntaxNode | undefined, field: string): SyntaxNode[] {
  const held: unknown = parent?.[field]
  if (!Array.isArray(held)) return []
  return held.filter(isNode)
}

// --- Parsing ---

export function parseModule(source: string): SyntaxNode & { body: SyntaxNode[] } {
  const module: unknown = TypeScriptParser.parse(source, {
    sourceType: 'module',
    ecmaVersion: 'latest'
  })
  if (!isNode(module)) throw new Error('Expected a module')
  return Object.assign({ ...module }, { body: children(module, 'body') })
}

/** Parses `source`, one statement, and takes the node its `field` holds. */
function parsePart(source: string, field: string, failure: string): SyntaxNode {
  const [statement] = parseModule(source).body
  const part = child(statement, field)
  if (part === undefined) throw new Error(failure)
  return part
}

export function parseExpression(source: string): SyntaxNode {
  // The parentheses make an object literal an expression rather than a block.
  return parsePart(`(${source})`, 'expression', `Expected an expression: ${source}`)
}

export function parseType(source: string): SyntaxNode {
  return parsePart(`type T = ${source}`, 'typeAnnotation', `Expected a type: ${source}`)
}

// --- Filling templates ---

/** Fills a placeholder that stands as a property's value by taking the property out. */
export const OMIT = Symbol('omit')

/** What each placeholder of a template becomes, by its name with the `$`. */
type Holes = Record<string, SyntaxNode | typeof OMIT>

/** The name a node would have as a placeholder, for the three kinds that can be one. */
function placeholderName(node: SyntaxNode): unknown {
  switch (node.type) {
    case 'Identifier':
      return node.name
    case 'Literal':
      return node.value
    case 'TSTypeReference':
      return child(node, 'typeName')?.name
    default:
      return undefined
  }
}

/**
 * A copy of `template` with its placeholders filled. `$name` can be written as an identifier, a
 * type reference, or a string literal, whichever parses where the hole is.
 */
export function fill<Template extends SyntaxNode>(template: Template, holes: Holes): Template {
  const lookUp = (name: unknown) => (typeof name === 'string' ? holes[name] : undefined)

  const omits = (node: SyntaxNode) =>
    node.type === 'Property' && lookUp(child(node, 'value')?.name) === OMIT

  const fillNode = (node: SyntaxNode): SyntaxNode => {
    const filling = lookUp(placeholderName(node))
    if (!filling || filling === OMIT) {
      return mapChildren(node, (inner) => (omits(inner) ? null : fillNode(inner)))
    }
    const filled = structuredClone(filling)
    // `$props: $Props` fills the name and, apart from it, the type written after it.
    const annotation = child(node, 'typeAnnotation')
    if (annotation) filled.typeAnnotation = fillNode(annotation)
    return filled
  }

  return fillNode(template) as Template
}

// --- Printing ---

export function printModule(module: SyntaxNode): string {
  const { code } = esrap.print(module, typescript(), { indent: '  ' })
  return code
}

/** An expression alone, without the `;` it would end with as a statement. */
export function printExpression(expression: SyntaxNode): string {
  const statement: SyntaxNode = { type: 'ExpressionStatement', expression }
  const code = printModule({ type: 'Program', sourceType: 'module', body: [statement] }).trim()
  return code.endsWith(';') ? code.slice(0, -1) : code
}

// --- Building ---

export function identifier(name: string): SyntaxNode {
  return { type: 'Identifier', name }
}

export function string(value: string): SyntaxNode {
  return { type: 'Literal', value }
}

/** A finite number. Source has no negative literal, so one below zero is a `-` and its magnitude. */
export function number(value: number): SyntaxNode {
  if (!Number.isFinite(value)) throw new Error(`Not a finite number: ${value}`)
  const magnitude: SyntaxNode = { type: 'Literal', value: Math.abs(value) }
  if (value >= 0) return magnitude
  return { type: 'UnaryExpression', prefix: true, operator: '-', argument: magnitude }
}

export function array(elements: SyntaxNode[]): SyntaxNode {
  return { type: 'ArrayExpression', elements }
}

/** `callee(...args)`, for a function in scope by that name. */
export function call(callee: string, args: SyntaxNode[]): SyntaxNode {
  return {
    type: 'CallExpression',
    optional: false,
    callee: identifier(callee),
    arguments: args
  }
}

/** ASCII names only; the printer escapes nothing in an identifier. */
const BARE_NAME = /^(?!\d)[\w$]+$/

/** A property's name: bare where the grammar takes it so, quoted otherwise. */
function key(name: string): SyntaxNode {
  return BARE_NAME.test(name) ? identifier(name) : string(name)
}

export function object(entries: ReadonlyArray<readonly [string, SyntaxNode]>): SyntaxNode {
  const properties = entries.map(([name, value]): SyntaxNode => ({
    type: 'Property',
    kind: 'init',
    computed: false,
    shorthand: false,
    method: false,
    key: key(name),
    value
  }))
  return { type: 'ObjectExpression', properties }
}

/** A type that is any of the given strings. */
export function stringUnionType(values: string[]): SyntaxNode {
  const types = values.map((value): SyntaxNode => ({
    type: 'TSLiteralType',
    literal: string(value)
  }))
  return types.length === 1 ? types[0] : { type: 'TSUnionType', types }
}

/** An object type's members: name, type, and `true` for one that may be left out. */
export function objectType(entries: Array<[string, SyntaxNode, boolean?]>): SyntaxNode {
  const members = entries.map(([name, type, optional]): SyntaxNode => ({
    type: 'TSPropertySignature',
    computed: false,
    optional: optional === true,
    key: key(name),
    typeAnnotation: { type: 'TSTypeAnnotation', typeAnnotation: type }
  }))
  return { type: 'TSTypeLiteral', members }
}
