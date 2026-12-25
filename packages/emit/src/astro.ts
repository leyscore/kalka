import { escapeAttribute, escapeText } from 'entities'

import { printExpression, printModule, type SyntaxNode } from './estree'
import { KEEPS_SPACES, printOnLines, VOID, type Depth } from './lines'

// --- Template model ---

/** `name="value"`, `name={expression}`, or the name alone for a null value. */
export interface AstroAttribute {
  name: string
  value: string | SyntaxNode | null
}

export interface AstroElement {
  type: 'element'
  tag: string
  attributes: AstroAttribute[]
  children: AstroNode[]
  /** Whether every space in it shows, so that it is written on no other lines than its own. */
  keepsSpaces?: boolean
}

export type AstroNode =
  /** Text a design holds, spaces included. It is never read as template syntax. */
  | { type: 'text'; value: string }
  /** `{expression}` */
  | { type: 'expression'; expression: SyntaxNode }
  | { type: 'comment'; value: string }
  /** What a script or a stylesheet holds, which Astro passes on as it is. */
  | { type: 'raw'; value: string }
  /** `<!doctype html>` */
  | { type: 'doctype' }
  | AstroElement

export interface AstroComponent {
  /** What goes between the `---` fences, as an `es` program. */
  script: SyntaxNode & { body: SyntaxNode[] }
  template: AstroNode[]
  /** Whether spaces between elements are written as they are given, and not laid out again. */
  keepsSpaces?: boolean
}

// --- Making nodes ---

export const element = (
  tag: string,
  attributes: AstroAttribute[] = [],
  children: AstroNode[] = []
): AstroElement => ({ type: 'element', tag, attributes, children })

export const text = (value: string): AstroNode => ({ type: 'text', value })

export const expression = (value: SyntaxNode): AstroNode => ({
  type: 'expression',
  expression: value
})

// --- Printing ---

/** Has Astro leave a script, a stylesheet or a slot to the browser. */
export const INLINE = 'is:inline'

const isComponent = (tag: string) => /^[A-Z]/.test(tag)

const printText = (value: string): string =>
  escapeText(value).replaceAll('{', '&#123;').replaceAll('}', '&#125;')

function printAttribute({ name, value }: AstroAttribute): string {
  if (value === null) return ` ${name}`
  if (typeof value !== 'string') return ` ${name}={${printExpression(value)}}`
  return ` ${name}="${escapeAttribute(value)}"`
}

/** A prop is text as it is written, where no entity is read: one with a quote is a string. */
function printProp(attribute: AstroAttribute): string {
  const { name, value } = attribute
  if (typeof value !== 'string') return printAttribute(attribute)
  if (!/["\\\r\n]/.test(value)) return ` ${name}="${value}"`
  return ` ${name}={${printExpression({ type: 'Literal', value })}}`
}

const printChildren = (nodes: readonly AstroNode[], depth: Depth): string =>
  printOnLines(nodes, depth, (node) => printNode(node, depth))

/** A node whose children are `depth` levels in, or as they are written for a null depth. */
function printNode(node: AstroNode, depth: Depth): string {
  switch (node.type) {
    case 'text':
      return printText(node.value)
    case 'expression':
      return `{${printExpression(node.expression)}}`
    case 'comment':
      return `<!--${node.value}-->`
    case 'raw':
      return node.value
    case 'doctype':
      return '<!doctype html>'
    default:
      return printElement(node, depth)
  }
}

function printElement(element: AstroElement, depth: Depth): string {
  const { tag, attributes, children, keepsSpaces } = element
  const written = attributes.map(isComponent(tag) ? printProp : printAttribute).join('')
  if (VOID.has(tag)) return `<${tag}${written}>`
  const isOwn =
    isComponent(tag) || (tag === 'slot' && !attributes.some(({ name }) => name === INLINE))
  if (children.length === 0 && isOwn) return `<${tag}${written} />`
  const inner = depth === null || keepsSpaces || KEEPS_SPACES.has(tag) ? null : depth + 1
  return `<${tag}${written}>${printChildren(children, inner)}</${tag}>`
}

/** An `.astro` file. */
export function printComponent({ script, template, keepsSpaces }: AstroComponent): string {
  const code = printModule(script).trim()
  const markup = printChildren(template, keepsSpaces ? null : 0).trim()
  return `${code ? `---\n${code}\n---\n` : ''}${markup}\n`
}
