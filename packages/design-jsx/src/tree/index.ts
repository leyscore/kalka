import { isRecord } from '../validation'

export type {
  BaseProps,
  ComponentProps,
  InstanceProps,
  PaintProp,
  StyleProps,
  TextProps
} from './props'

export type TreeChild = TreeNode | string

/** An element ready to render: what it is, how it is set up, and what is inside it. */
export interface TreeNode {
  type: string
  props: Record<string, unknown>
  children: TreeChild[]
  /** The line it was written on, for callers that map layers back to source. */
  source?: { line: number }
}

/** The type of `<>…</>`, which stands for its children and draws nothing itself. */
export const FRAGMENT = ''

/** How deep components may return components, so one that returns itself ends in an error. */
const MAX_COMPONENT_DEPTH = 100

export function isTreeNode(value: unknown): value is TreeNode {
  if (!isRecord(value)) return false
  return typeof value.type === 'string' && 'props' in value && Array.isArray(value.children)
}

/** The child elements, without the text between them. */
export function childElements(tree: TreeNode): TreeNode[] {
  return tree.children.filter(isTreeNode)
}

/** The text written directly inside an element. */
export function ownText(tree: TreeNode): string {
  return tree.children.filter((child) => typeof child === 'string').join('')
}

/** What JSX leaves in `children`, as tree children: text, elements, and fragments opened up. */
function resolveChildren(values: readonly unknown[], depth: number): TreeChild[] {
  const children: TreeChild[] = []
  for (const value of values) {
    if (typeof value === 'string' || typeof value === 'number') {
      children.push(String(value))
      continue
    }
    const tree = resolveToTree(value, depth)
    if (tree?.type === FRAGMENT) children.push(...tree.children)
    else if (tree) children.push(tree)
  }
  return children
}

/**
 * The tree an element describes, calling the components it is made of. Null for what draws
 * nothing, such as `null`, `false`, or a component that returns them.
 */
export function resolveToTree(element: unknown, depth = 0): TreeNode | null {
  if (depth > MAX_COMPONENT_DEPTH) throw new Error('Component resolution depth exceeded')
  if (isTreeNode(element)) return element
  if (!isRecord(element)) return null
  const { type, props } = element
  if (!isRecord(props)) return null
  if (typeof type === 'function') return resolveToTree(type(props), depth + 1)
  if (typeof type !== 'string') return null
  const { children, ...own } = props
  // `children` is one child or a list, where `{items.map(…)}` leaves a list of its own.
  const inside = Array.isArray(children) ? children.flat() : [children]
  return { type, props: own, children: resolveChildren(inside, depth + 1) }
}

/** Builds a tree node the way a JSX element does: `children` among the props, nested freely. */
export function node(type: string, props: Record<string, unknown>): TreeNode {
  const { children, ...own } = props
  return { type, props: own, children: resolveChildren([children].flat(Infinity), 0) }
}
