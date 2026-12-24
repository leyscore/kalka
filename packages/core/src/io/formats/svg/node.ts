/** An element of an SVG drawing. A string among its children is text, escaped when written. */
export interface SVGNode {
  tag: string
  attrs: Record<string, string | number>
  children: Array<SVGNode | string>
}

/** Attributes as the exporter builds them up; an undefined one is not written. */
export type SVGAttrs = Record<string, string | number | null | undefined>

/** An element without its unset attributes and absent children. */
export function svg(
  tag: string,
  attrs: SVGAttrs,
  ...children: ReadonlyArray<SVGNode | string | null | undefined | false>
): SVGNode {
  const element: SVGNode = { tag, attrs: {}, children: [] }
  for (const [name, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined) element.attrs[name] = value
  }
  for (const child of children) {
    if (typeof child === 'string' || child) element.children.push(child)
  }
  return element
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;'
}

function escaped(value: string, special: RegExp): string {
  return value.replace(special, (character) => ENTITIES[character] ?? character)
}

const inAttribute = (value: string | number) => escaped(String(value), /[&<"]/g)
const inText = (value: string) => escaped(value, /[&<>]/g)

function openingTag({ tag, attrs }: SVGNode): string {
  const written = Object.entries(attrs).map(([name, value]) => ` ${name}="${inAttribute(value)}"`)
  return `<${tag}${written.join('')}`
}

/** Text and what is inside it, on one line: a line break there would be drawn as a space. */
function inline(node: SVGNode | string): string {
  if (typeof node === 'string') return inText(node)
  return `${openingTag(node)}>${node.children.map(inline).join('')}</${node.tag}>`
}

/** Adds an element's lines to `lines`, two spaces deeper than what holds it. */
function writeLines(node: SVGNode, indent: string, lines: string[]): void {
  if (node.children.length === 0) {
    lines.push(`${indent}${openingTag(node)}/>`)
    return
  }
  const elements = node.children.filter((child) => typeof child !== 'string')
  if (node.tag === 'text' || elements.length < node.children.length) {
    lines.push(indent + inline(node))
    return
  }
  lines.push(`${indent}${openingTag(node)}>`)
  for (const child of elements) writeLines(child, `${indent}  `, lines)
  lines.push(`${indent}</${node.tag}>`)
}

/** An element as markup, one element to a line, starting `indent` levels in. */
export function renderSVGNode(node: SVGNode, indent = 0): string {
  const lines: string[] = []
  writeLines(node, '  '.repeat(indent), lines)
  return lines.join('\n')
}
