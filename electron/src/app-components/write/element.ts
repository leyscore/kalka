import type {
  AttributeNode,
  DirectiveNode,
  ElementNode,
  TemplateChildNode
} from '@vue/compiler-core'
import { parse as parseSFC } from 'vue/compiler-sfc'

import { bare, inside, listed, nameOf, parseModule, visit, type Syntax } from '../syntax'

/** Text of a file an element's words or classes are written in, without its quotes. */
export interface Said {
  start: number
  end: number
  /** The quote around it in a script; none in markup. */
  quote?: string
  /** Whether it is the value of an attribute, which ends at a quote. */
  inAttribute?: boolean
}

/** An element in the code, read the same in JSX and in a Vue template. */
export interface CodeElement {
  /** Where an attribute can be added. */
  attributesAt: number
  /** What `className` or `class` says: plain texts, and the expressions to look for more in. */
  classes: { said: Said[]; expressions: Syntax[] } | null
  /** Its `style`: where a declaration is added, with those already there, or null when computed. */
  style: { said: Said | null; object: Syntax | null } | null
  /** The texts right inside it. */
  words: Said[]
  isVue: boolean
}

export function elementAt(code: string, file: string, start: number): CodeElement | null {
  return file.endsWith('.vue') ? templateElement(code, file, start) : jsxElement(code, file, start)
}

function jsxElement(code: string, file: string, start: number): CodeElement | null {
  let found: Syntax | undefined
  visit(parseModule(code, file), (node) => {
    if (node.type === 'JSXElement' && inside(node, 'openingElement')?.start === start) found = node
    return !found
  })
  const opening = inside(found, 'openingElement')
  const name = inside(opening, 'name')
  if (!opening || !name) return null
  const valueOf = (attribute: string) => {
    const node = listed(opening, 'attributes').find(
      (one) => nameOf(inside(one, 'name')) === attribute
    )
    const value = inside(node, 'value')
    return value?.type === 'JSXExpressionContainer' ? bare(inside(value, 'expression')) : value
  }
  const className = valueOf('className')
  const style = valueOf('style')
  const plain = (node: Syntax): Said => ({ start: node.start + 1, end: node.end - 1 })
  const isAttribute = className?.type === 'StringLiteral' && code[className.start - 1] === '='
  return {
    attributesAt: (inside(opening, 'typeParameters') ?? inside(opening, 'typeArguments') ?? name)
      .end,
    classes: className
      ? {
          said: isAttribute ? [plain(className)] : [],
          expressions: isAttribute ? [] : [className]
        }
      : null,
    style: style ? { said: null, object: style.type === 'ObjectExpression' ? style : null } : null,
    words: listed(found, 'children')
      .filter((child) => child.type === 'JSXText')
      .map(({ start: from, end }) => trimmed(code, from, end))
      .filter((said) => said.end > said.start),
    isVue: false
  }
}

const trimmed = (code: string, start: number, end: number): Said => {
  const text = code.slice(start, end)
  return {
    start: start + text.length - text.trimStart().length,
    end: Math.max(end - (text.length - text.trimEnd().length), start)
  }
}

function templateElement(code: string, file: string, start: number): CodeElement | null {
  const root = parseSFC(code, { filename: file, sourceMap: false }).descriptor.template?.ast
  const element = root && templateNode(root.children, start)
  if (!element) return null
  const attribute = (name: string) =>
    element.props.find((prop): prop is AttributeNode => prop.type === 6 && prop.name === name)
  const bound = (name: string) =>
    element.props.find(
      (prop): prop is DirectiveNode =>
        prop.type === 7 && prop.name === 'bind' && prop.arg?.type === 4 && prop.arg.content === name
    )
  /** The text of an attribute, inside its quotes. */
  const saidOf = (one: AttributeNode | undefined): Said | null =>
    one?.value ? { start: one.value.loc.start.offset + 1, end: one.value.loc.end.offset - 1 } : null
  const plain = saidOf(attribute('class'))
  const expression = bound('class')?.exp
  const classes = {
    said: plain ? [plain] : [],
    expressions: expression ? parsed(expression.loc) : []
  }
  const style = saidOf(attribute('style'))
  return {
    attributesAt: start + 1 + element.tag.length,
    classes: plain || expression ? classes : null,
    style: style || bound('style') ? { said: style, object: null } : null,
    words: element.children
      .filter((child) => child.type === 2)
      .map(({ loc }) => trimmed(code, loc.start.offset, loc.end.offset))
      .filter((said) => said.end > said.start),
    isVue: true
  }
}

/** An expression of a template, at its places in the file. */
export function parsed(loc: { source: string; start: { offset: number } }): Syntax[] {
  try {
    // Spaces in front put each node where it is in the file.
    const program = parseModule(`${' '.repeat(loc.start.offset - 1)}(${loc.source})`, 'template.ts')
    return listed(program, 'body').flatMap((statement) => inside(statement, 'expression') ?? [])
  } catch {
    return []
  }
}

function templateNode(nodes: readonly TemplateChildNode[], start: number): ElementNode | null {
  for (const node of nodes) {
    if (node.type !== 1) continue
    if (node.loc.start.offset === start) return node
    if (node.loc.start.offset < start && node.loc.end.offset > start)
      return templateNode(node.children, start)
  }
  return null
}
