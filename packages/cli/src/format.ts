import { entity } from 'agentfmt'

import type { SceneNode } from '@kalka/scene-graph'

export {
  bold,
  cyan,
  dim,
  entity,
  fail,
  green,
  histogram,
  kv,
  list,
  node,
  ok,
  red,
  summary,
  tree,
  warn,
  type ListItem,
  type TreeNode
} from 'agentfmt'

/** Layer types that read better under another name; the rest print in lower case. */
const TYPE_LABELS = new Map([
  ['RECTANGLE', 'rect'],
  ['ROUNDED_RECTANGLE', 'rounded-rect'],
  ['COMPONENT_SET', 'component-set'],
  ['BOOLEAN_OPERATION', 'boolean'],
  ['CANVAS', 'page']
])

export function typeLabel(type: string): string {
  return TYPE_LABELS.get(type) ?? type.toLowerCase()
}

/** A layer as the RPC commands return it. */
export type NamedLayer = Pick<SceneNode, 'id' | 'name'> & { type: string }

/** `[frame] "Card" (1:2)` */
export function layerTitle({ type, name, id }: NamedLayer): string {
  return entity(typeLabel(type), name, id)
}

/** `1 page`, `3 pages` */
export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

/** `png or jpg`; `png, jpg, or svg` */
export function either(values: readonly string[]): string {
  const last = values.at(-1) ?? ''
  if (values.length <= 2) return values.join(' or ')
  return `${values.slice(0, -1).join(', ')}, or ${last}`
}

/** The values of a list item that have something to say. */
export function details(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => Boolean(value)))
}
