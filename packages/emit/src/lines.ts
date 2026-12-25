/** How markup is laid out on lines, whatever the template language it is written in. */

const INDENT = '  '

/** Elements that hold nothing and have no end tag. */
export const VOID = new Set(
  'area base br col embed hr img input link meta param source track wbr'.split(' ')
)
/** Elements in which every space is part of the text. */
export const KEEPS_SPACES = new Set(['pre', 'textarea', 'script', 'style'])

/** How many levels in the children of an element are, or null when they stay as written. */
export type Depth = number | null

/** The start of a line `depth` levels in, after `breaks` line breaks. */
export const newLine = (depth: number, breaks = 1): string =>
  '\n'.repeat(breaks) + INDENT.repeat(Math.max(0, depth))

/** Whether a node is nothing but the end of a line. */
export const isLineBreak = (node: { type: string } | undefined): boolean =>
  node?.type === 'text' &&
  'value' in node &&
  /^[ \t\n\r\f]*\n[ \t\n\r\f]*$/.test(String(node.value))

/** Prints nodes side by side, the line breaks between them starting the next `depth` levels in. */
export function printOnLines<Node extends { type: string }>(
  nodes: readonly Node[],
  depth: Depth,
  print: (node: Node, at: number) => string
): string {
  const last = nodes.length - 1
  return nodes
    .map((node, at) => {
      if (depth === null || !isLineBreak(node) || !('value' in node)) return print(node, at)
      const breaks = String(node.value).split('\n').length - 1
      // The last one is before the end tag, which goes back to its element's own place.
      return newLine(at === last ? depth - 1 : depth, Math.min(breaks, 2))
    })
    .join('')
}
