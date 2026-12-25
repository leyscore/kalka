import { escapeAttribute, escapeText } from 'entities'

import { isLineBreak, KEEPS_SPACES, newLine, printOnLines, VOID, type Depth } from './lines'

// --- Expressions ---

/** What a tag or an output reads: a variable by its path, or words. */
export type LiquidValue = { variable: string } | { words: string } | { flag: boolean } | null

export interface LiquidFilter {
  name: string
  /** What goes after its colon. */
  argument?: LiquidValue
  /** What goes there under a name, such as `width: 1200`. */
  named?: Record<string, number>
}

export interface LiquidExpression {
  value: LiquidValue
  filters?: LiquidFilter[]
}

/** Whether a variable is one of some words, is set at all, or is on. */
export type LiquidTest =
  | { variable: string; is: string[] }
  | { variable: string; given: true }
  | { variable: string; on: true }

export interface LiquidBranch<Content> {
  /** Null for what is left, which only the last branch can be for. */
  test: LiquidTest | null
  content: Content
}

// --- Template model ---

/** What the value of an attribute, or a variable, is put together from. */
export type LiquidPart =
  /** Text a design holds. It is never read as Liquid. */
  | { type: 'text'; value: string }
  /** `{{ expression }}` */
  | { type: 'output'; expression: LiquidExpression }
  | { type: 'choice'; branches: LiquidBranch<LiquidPart[]>[] }

export type LiquidAttribute =
  /** `name="value"`, or the name alone for a null value. */
  | { name: string; value: LiquidPart[] | null }
  /** Attributes that are there only for some values of a variable. */
  | { branches: LiquidBranch<LiquidAttribute[]>[] }
  /** Attributes that a variable has written out. */
  | { attributes: string }

export interface LiquidElement {
  type: 'element'
  tag: string
  attributes: LiquidAttribute[]
  children: LiquidNode[]
  /** Whether every space in it shows, so that it is written on no other lines than its own. */
  keepsSpaces?: boolean
}

/** `{% render 'name', key: value %}`, and what has to be put in variables first. */
export interface LiquidRender {
  type: 'render'
  snippet: string
  arguments: Record<string, LiquidValue>
  before: LiquidStatement[]
}

/** A tag that gives a variable its value and draws nothing. */
export type LiquidStatement =
  | { type: 'assign'; name: string; expression: LiquidExpression }
  /** Words put together, or markup. */
  | { type: 'capture'; name: string; words: LiquidPart[] }
  | { type: 'capture'; name: string; markup: LiquidNode[] }
  | { type: 'when'; branches: LiquidBranch<LiquidStatement[]>[] }

export type LiquidNode =
  | LiquidPart
  | LiquidElement
  | LiquidRender
  | LiquidStatement
  | { type: 'comment'; value: string }
  /** What a script or a stylesheet holds. */
  | { type: 'raw'; value: LiquidPart[] }
  | { type: 'doctype' }
  /** `{% section 'name' %}` */
  | { type: 'section'; name: string }
  | { type: 'for'; item: string; of: string; children: LiquidNode[] }
  /** Markup for some values of a variable. */
  | { type: 'branches'; branches: LiquidBranch<LiquidNode[]>[] }

export interface LiquidParameter {
  name: string
  type: 'string' | 'boolean'
  optional: boolean
}

export interface LiquidFile {
  /** What a snippet takes, for its `{% doc %}`. */
  parameters?: LiquidParameter[]
  template: LiquidNode[]
  /** The settings of a section, written in its `{% schema %}`. */
  schema?: object
  /** Whether spaces between elements are written as they are given, and not laid out again. */
  keepsSpaces?: boolean
}

// --- Making nodes ---

export const text = (value: string): Extract<LiquidPart, { type: 'text' }> => ({
  type: 'text',
  value
})

export const output = (value: LiquidValue, ...filters: LiquidFilter[]): LiquidPart => ({
  type: 'output',
  expression: { value, filters }
})

export const variable = (path: string): LiquidValue => ({ variable: path })

export const element = (
  tag: string,
  attributes: LiquidAttribute[] = [],
  children: LiquidNode[] = []
): LiquidElement => ({ type: 'element', tag, attributes, children })

export const attribute = (name: string, value: string | null): LiquidAttribute => ({
  name,
  value: value === null ? null : [text(value)]
})

/** Whether words can go between quotes in a tag. Liquid has no way to escape one there. */
export const isQuotable = (words: string): boolean =>
  !(words.includes("'") && words.includes('"')) && !/[%}]\}|\{[{%]/.test(words)

// --- Printing ---

function printWords(words: string): string {
  if (!isQuotable(words)) throw new Error(`Liquid cannot quote ${JSON.stringify(words)}`)
  return words.includes("'") ? `"${words}"` : `'${words}'`
}

function printValue(value: LiquidValue): string {
  if (value === null) return 'nil'
  if ('variable' in value) return value.variable
  return 'flag' in value ? String(value.flag) : printWords(value.words)
}

function printExpression({ value, filters = [] }: LiquidExpression): string {
  const written = filters.map(({ name, argument, named = {} }) => {
    const all = [
      ...(argument === undefined ? [] : [printValue(argument)]),
      ...Object.entries(named).map(([key, number]) => `${key}: ${number}`)
    ]
    return all.length > 0 ? `${name}: ${all.join(', ')}` : name
  })
  return [printValue(value), ...written].join(' | ')
}

function printTest(test: LiquidTest): string {
  if ('is' in test)
    return test.is.map((words) => `${test.variable} == ${printWords(words)}`).join(' or ')
  return 'given' in test ? `${test.variable} != nil` : test.variable
}

function printBranches<Content>(
  branches: readonly LiquidBranch<Content>[],
  print: (content: Content) => string
): string {
  const written = branches.map(({ test, content }, at) => {
    const tag = test ? `${at === 0 ? 'if' : 'elsif'} ${printTest(test)}` : 'else'
    return `{% ${tag} %}${print(content)}`
  })
  return `${written.join('')}{% endif %}`
}

/** Where text goes, which says what has to be escaped in it. */
type Place = 'markup' | 'attribute' | 'words'

/** What Liquid would take for the start of a tag: a brace before another, or before what follows. */
const OPENING = /\{(?=[{%]|$)/g

const OPENINGS: Record<Place, string> = {
  markup: '&#123;',
  attribute: '&#123;',
  words: "{{ '{' }}"
}

function printText(value: string, place: Place): string {
  const escape = { markup: escapeText, attribute: escapeAttribute, words: String }[place]
  return escape(value).replaceAll(OPENING, OPENINGS[place])
}

const printParts = (parts: readonly LiquidPart[], place: Place): string =>
  parts.map((part) => printPart(part, place)).join('')

function printPart(part: LiquidPart, place: Place): string {
  if (part.type === 'text') return printText(part.value, place)
  if (part.type === 'output') return `{{ ${printExpression(part.expression)} }}`
  return printBranches(part.branches, (content) => printParts(content, place))
}

/** Scripts and styles go as they are, unless Liquid would read something in them. */
function printRaw(parts: readonly LiquidPart[]): string {
  return parts
    .map((part) => {
      if (part.type !== 'text' || part.value.search(OPENING) === -1) return printPart(part, 'words')
      const canSkip = !/\{%-?\s*endraw/.test(part.value)
      return canSkip ? `{% raw %}${part.value}{% endraw %}` : printText(part.value, 'words')
    })
    .join('')
}

function printAttribute(attribute: LiquidAttribute): string {
  if ('branches' in attribute)
    return printBranches(attribute.branches, (inner) => inner.map(printAttribute).join(''))
  if ('attributes' in attribute) return ` {{ ${attribute.attributes} }}`
  const { name, value } = attribute
  return value === null ? ` ${name}` : ` ${name}="${printParts(value, 'attribute')}"`
}

function printElement(element: LiquidElement, depth: Depth): string {
  const { tag, attributes, children, keepsSpaces } = element
  const start = `<${tag}${attributes.map(printAttribute).join('')}>`
  if (VOID.has(tag)) return start
  const inner = depth === null || keepsSpaces || KEEPS_SPACES.has(tag) ? null : depth + 1
  return `${start}${printNodes(children, inner)}</${tag}>`
}

function printStatement(statement: LiquidStatement): string {
  if (statement.type === 'assign')
    return `{% assign ${statement.name} = ${printExpression(statement.expression)} %}`
  if (statement.type === 'when')
    return printBranches(statement.branches, (inner) => inner.map(printStatement).join(''))
  const content =
    'words' in statement ? printParts(statement.words, 'words') : printNodes(statement.markup, null)
  return `{% capture ${statement.name} %}${content}{% endcapture %}`
}

/** A snippet, on lines of its own where `line` is what starts one and spaces do not show. */
function printRender({ snippet, arguments: given, before }: LiquidRender, line: string): string {
  const values = Object.entries(given).map(([name, value]) => `${name}: ${printValue(value)}`)
  const render = `{% render ${[printWords(snippet), ...values].join(', ')} %}`
  return [...before.map(printStatement), render].join(line)
}

/** A node on a line `depth` levels in; `line` starts another there, or is empty. */
function printNode(node: LiquidNode, depth: Depth, line: string): string {
  switch (node.type) {
    case 'text':
    case 'output':
    case 'choice':
      return printPart(node, 'markup')
    case 'comment':
      return `<!--${printText(node.value, 'words')}-->`
    case 'raw':
      return printRaw(node.value)
    case 'doctype':
      return '<!doctype html>'
    case 'section':
      return `{% section ${printWords(node.name)} %}`
    case 'render':
      return printRender(node, line)
    case 'for': {
      const inner = depth === null ? null : depth + 1
      return `{% for ${node.item} in ${node.of} %}${printNodes(node.children, inner)}{% endfor %}`
    }
    case 'branches':
      return printBranches(node.branches, (content) =>
        printNodes(content, depth === null ? null : depth + 1)
      )
    case 'element':
      return printElement(node, depth)
    default:
      return printStatement(node)
  }
}

const printNodes = (nodes: readonly LiquidNode[], depth: Depth): string =>
  printOnLines(nodes, depth, (node, at) => {
    // Beside a line break there is a space already, so one more line changes nothing.
    const isAlone = depth !== null && (at === 0 || isLineBreak(nodes[at - 1]))
    return printNode(node, depth, isAlone && isLineBreak(nodes[at + 1]) ? newLine(depth) : '')
  })

function printDoc(parameters: readonly LiquidParameter[]): string {
  const lines = parameters.map(({ name, type, optional }) => {
    const written = optional ? `[${name}]` : name
    return `  @param {${type}} ${written}\n`
  })
  return lines.length > 0 ? `{% doc %}\n${lines.join('')}{% enddoc %}\n` : ''
}

/** A `.liquid` file. */
export function printFile({ parameters, template, schema, keepsSpaces }: LiquidFile): string {
  const markup = printNodes(template, keepsSpaces ? null : 0).trim()
  const settings = schema
    ? `\n{% schema %}\n${JSON.stringify(schema, null, 2)}\n{% endschema %}\n`
    : ''
  return `${printDoc(parameters ?? [])}${markup}\n${settings}`
}
