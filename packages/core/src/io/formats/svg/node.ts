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

/** Adds a node's lines to `lines`, two spaces deeper than what holds it. */
function writeLines(node: SVGNode | string, indent: string, lines: string[]): void {
  if (typeof node === 'string') {
    lines.push(indent + inText(node))
    return
  }
  let opening = `${indent}<${node.tag}`
  for (const [name, value] of Object.entries(node.attrs)) {
    opening += ` ${name}="${inAttribute(value)}"`
  }

  const first = node.children.at(0)
  if (first === undefined) {
    lines.push(`${opening}/>`)
    return
  }
  const closing = `</${node.tag}>`
  // Text alone stays on its element's line, since a line break around it would be drawn.
  if (typeof first === 'string' && node.children.length === 1) {
    lines.push(`${opening}>${inText(first)}${closing}`)
    return
  }
  lines.push(`${opening}>`)
  for (const child of node.children) writeLines(child, `${indent}  `, lines)
  lines.push(indent + closing)
}

/** An element as markup, one element to a line, starting `indent` levels in. */
export function renderSVGNode(node: SVGNode, indent = 0): string {
  const lines: string[] = []
  writeLines(node, '  '.repeat(indent), lines)
  return lines.join('\n')
}
