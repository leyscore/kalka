import {
  fromPlainObject,
  generate,
  parse,
  toPlainObject,
  // eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
  type CssNodePlain as CSSNodePlain,
  type SelectorPlain as Selector
} from 'css-tree'

/** What makes a selector win over those of the editor, and by as much for each of them. */
const STRONGER: CSSNodePlain = {
  type: 'PseudoClassSelector',
  name: 'not',
  children: [
    {
      type: 'SelectorList',
      children: [{ type: 'Selector', children: [{ type: 'IdSelector', name: 'kalka' }] }]
    }
  ]
}

/** Whether a selector is for something other than an element inside the page. */
const isOutside = ({ children }: Selector): boolean =>
  children.some(
    (part) =>
      part.type === 'PseudoElementSelector' ||
      (part.type === 'PseudoClassSelector' && /^(?:root|before|after)$/i.test(part.name)) ||
      (part.type === 'TypeSelector' && /^(?:html|body)$/i.test(part.name))
  )

/** Only the positions that some rules give, without the rules that give none. */
function positionsOf(nodes: readonly CSSNodePlain[], isNested = false): CSSNodePlain[] {
  return nodes.flatMap((node): CSSNodePlain[] => {
    if (node.type === 'Declaration') return node.property.toLowerCase() === 'position' ? [node] : []
    if (node.type === 'Atrule') {
      if (!node.block || /keyframes$/i.test(node.name)) return []
      const children = positionsOf(node.block.children, isNested)
      return children.length > 0 ? [{ ...node, block: { type: 'Block', children } }] : []
    }
    if (node.type !== 'Rule' || node.prelude.type !== 'SelectorList') return []
    const children = positionsOf(node.block.children, true)
    const selectors = node.prelude.children
      .filter((one): one is Selector => one.type === 'Selector' && !isOutside(one))
      // A nested selector is as strong as the one it is in.
      .map((one) => (isNested ? one : { ...one, children: [...one.children, STRONGER] }))
    if (children.length === 0 || selectors.length === 0) return []
    const prelude = { type: 'SelectorList' as const, children: selectors }
    return [{ ...node, prelude, block: { type: 'Block', children } }]
  })
}

/**
 * The positions of a stylesheet once more, for the editor: it makes every block `relative` with
 * a rule that wins over those of a design, and what a design lays over something else would fall
 * in line instead.
 */
export function editorPositions(css: string): string {
  const sheet = toPlainObject(parse(css))
  if (sheet.type !== 'StyleSheet') return ''
  return positionsOf(sheet.children)
    .map((node) => generate(fromPlainObject(node)))
    .join('\n')
}
