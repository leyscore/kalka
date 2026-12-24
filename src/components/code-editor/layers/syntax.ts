import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'

export interface TextRange {
  from: number
  to: number
}

export type SyntaxNode = ReturnType<typeof syntaxTree>['topNode']

/** How long one edit may wait for the parser, in ms; past it the tree covers part of the code. */
const PARSE_BUDGET = 250

/** The tree of the whole document, as far as the parser gets in time. */
export function documentTree(state: EditorState) {
  return ensureSyntaxTree(state, state.doc.length, PARSE_BUDGET) ?? syntaxTree(state)
}

export function textOf(state: EditorState, { from, to }: TextRange): string {
  return state.doc.sliceString(from, to)
}

export function openingTagOf(element: SyntaxNode): SyntaxNode | null {
  return element.getChild('JSXOpenTag') ?? element.getChild('JSXSelfClosingTag')
}

/** A tag's name, whichever kind it is: `Frame`, `div`, `Button.Root` or `svg:path`. */
export function tagNameOf(tag: SyntaxNode | null): SyntaxNode | null {
  if (!tag) return null
  const kinds = ['JSXIdentifier', 'JSXBuiltin', 'JSXMemberExpression', 'JSXNamespacedName']
  return kinds.map((kind) => tag.getChild(kind)).find((name) => name !== null) ?? null
}

/** The opening tag whose name is at a range, whatever the code after it has become. */
export function tagAt(state: EditorState, name: TextRange): SyntaxNode | null {
  let node: SyntaxNode | null = documentTree(state).resolveInner(name.from, 1)
  while (node && node.name !== 'JSXOpenTag' && node.name !== 'JSXSelfClosingTag') node = node.parent
  return node
}

export function attributeName(state: EditorState, attribute: SyntaxNode): string {
  return attribute.firstChild ? textOf(state, attribute.firstChild) : ''
}

/** The JSX element written exactly over a range, unless the code there became something else. */
export function elementOver(state: EditorState, { from, to }: TextRange): SyntaxNode | null {
  let node: SyntaxNode | null = documentTree(state).resolveInner(from, 1)
  while (node && node.name !== 'JSXElement') node = node.parent
  return node?.from === from && node.to === to ? node : null
}

/** What a literal is made of: values, a sign, and the objects and arrays that hold them. */
const LITERAL_PARTS = new Set(
  [
    'Number String BooleanLiteral null UnaryExpression ArithOp',
    'ObjectExpression ArrayExpression Property PropertyDefinition PropertyName { } [ ] , :'
  ].flatMap((names) => names.split(' '))
)

/**
 * Whether an attribute holds a plain value, which the canvas may replace. Anything else in
 * braces is the author's expression and is never overwritten.
 */
export function isLiteralAttribute(attribute: SyntaxNode): boolean {
  const braces = attribute.getChild('JSXEscape')
  let literal = true
  braces?.cursor().iterate(({ name, from }) => {
    const itself = name === 'JSXEscape' && from === braces.from
    literal &&= itself || LITERAL_PARTS.has(name)
    return literal
  })
  return literal
}

/** The indentation of the line at a position. */
export function indentAt({ doc }: EditorState, pos: number): string {
  const { text } = doc.lineAt(pos)
  return text.slice(0, text.length - text.trimStart().length)
}

/** Indents every line but the first, which goes where the caller puts it; blank lines stay so. */
export function reindent(code: string, indent: string): string {
  return code.replaceAll(/\n(?=[^\n])/g, `\n${indent}`)
}

/** An element's range, with its line and the break before it when nothing else is on it. */
export function wholeLines({ doc }: EditorState, { from, to }: TextRange): TextRange {
  const first = doc.lineAt(from)
  const last = doc.lineAt(to)
  const shared = doc.sliceString(first.from, from) + doc.sliceString(to, last.to)
  if (shared.trim()) return { from, to }
  return first.number > 1
    ? { from: first.from - 1, to: last.to }
    : { from: first.from, to: Math.min(last.to + 1, doc.length) }
}
