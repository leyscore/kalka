import { compact, sum } from 'es-toolkit'

/** Panes side by side, or one over the other. */
interface Split {
  type: 'split'
  id: string
  direction: 'horizontal' | 'vertical'
  /** Each child's share of the room, in percent. */
  sizes: number[]
  children: CanvasSplitNode[]
}

export type SplitDirection = Split['direction']
export type CanvasSplitNode = Split | { type: 'pane'; paneId: string }

/** The panes of a split view, in reading order. */
export function panesIn(node: CanvasSplitNode): string[] {
  return node.type === 'pane' ? [node.paneId] : node.children.flatMap(panesIn)
}

const evenSizes = (count: number) => Array.from({ length: count }, () => 100 / count)

/**
 * The view with one pane or split changed, or taken out when `change` returns null. What is left
 * alone in a split takes its whole place; the others share the room of what is gone.
 */
function withPart(
  node: CanvasSplitNode,
  id: string,
  change: (part: CanvasSplitNode) => CanvasSplitNode | null
): CanvasSplitNode | null {
  if ((node.type === 'pane' ? node.paneId : node.id) === id) return change(node)
  if (node.type === 'pane') return node
  const children = compact(node.children.map((child) => withPart(child, id, change)))
  if (children.length < 2) return children.at(0) ?? null
  const sizes = children.length === node.children.length ? node.sizes : evenSizes(children.length)
  return { ...node, children, sizes }
}

/** Halves a pane, its new neighbor to the right or below. */
export function splitPane(
  view: CanvasSplitNode,
  paneId: string,
  added: { splitId: string; paneId: string; direction: SplitDirection }
): CanvasSplitNode {
  const halve = (pane: CanvasSplitNode): CanvasSplitNode => ({
    type: 'split',
    id: added.splitId,
    direction: added.direction,
    children: [pane, { type: 'pane', paneId: added.paneId }],
    sizes: evenSizes(2)
  })
  return withPart(view, paneId, halve) ?? view
}

/** The view without a pane, or null when it was the only one. */
export function closePane(view: CanvasSplitNode, paneId: string): CanvasSplitNode | null {
  return withPart(view, paneId, () => null)
}

/** Gives a split's panes the shares they were dragged to; shares that make no sense are ignored. */
export function resizeSplit(
  view: CanvasSplitNode,
  splitId: string,
  shares: readonly number[]
): CanvasSplitNode {
  const total = sum(shares)
  if (!Number.isFinite(total) || shares.some((share) => share <= 0)) return view
  const resize = (split: CanvasSplitNode): CanvasSplitNode =>
    split.type === 'split' && split.children.length === shares.length
      ? { ...split, sizes: shares.map((share) => (share / total) * 100) }
      : split
  return withPart(view, splitId, resize) ?? view
}
