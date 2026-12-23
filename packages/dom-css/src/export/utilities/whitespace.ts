import type { DesignNode } from '#dom-css/types'

/** The tags whose boxes sit in a line of text, so a space beside one is drawn. */
const IN_LINE = new Set(
  (
    'a abbr audio b bdi bdo br button cite code data del dfn em i iframe img input ins kbd label ' +
    'mark meter output picture progress q s samp select small span strong sub sup svg textarea ' +
    'time u var video wbr canvas'
  ).split(' ')
)

/** How the content of an element is laid out, as far as its spaces go. */
export interface Flow {
  /** Whether spaces are drawn as they are written. */
  isKept: boolean
  /** Whether it lays its children out itself, and draws no space between them. */
  isBoxes: boolean
  /** Whether it is a box of its own, whose first and last spaces are not drawn. */
  isBlock: boolean
}

const isInLine = (node: DesignNode | undefined, blocks: ReadonlySet<DesignNode>) =>
  node !== undefined && (node.type === 'text' || (IN_LINE.has(node.tagName) && !blocks.has(node)))

/**
 * The children of an element without the spaces and new lines a browser does not draw, which JSX
 * would otherwise have to say. `blocks` are the ones that are boxes of their own by their style.
 */
export function withDrawnSpaces(
  children: readonly DesignNode[],
  { isKept, isBoxes, isBlock }: Flow,
  blocks: ReadonlySet<DesignNode>
): DesignNode[] {
  if (isKept) return [...children]
  return children.flatMap((node, at): DesignNode[] => {
    if (node.type !== 'text') return [node]
    const [before, after] = [at > 0 ? children[at - 1] : undefined, children.at(at + 1)]
    let text = node.text.replaceAll(/[ \t\r\n\f]+/g, ' ')
    const opens = before ? !isInLine(before, blocks) : isBlock
    const closes = after ? !isInLine(after, blocks) : isBlock
    if (isBoxes || opens) text = text.replace(/^ /, '')
    if (isBoxes || closes) text = text.replace(/ $/, '')
    return text === '' ? [] : [{ ...node, text }]
  })
}
