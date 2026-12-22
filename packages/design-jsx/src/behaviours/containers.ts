import type { BehaviourKind } from '@kalka/scene-graph'

import { node, type TreeChild, type TreeNode } from '../tree'
import { namesComponent, rekaRole } from './index'

/**
 * Slots that hold repeated parts, by slot. JSX may leave the slot out and write its parts
 * directly under the root, in which case it is added with this name.
 */
const CONTAINER_LABELS: Readonly<Record<string, string>> = {
  list: 'List',
  panels: 'Panels',
  items: 'Items'
}

const PREFIX = 'reka-container:'

/** The slot an added container draws; undefined for elements the JSX wrote. */
export function containerSlot(type: string): string | undefined {
  return type.startsWith(PREFIX) ? type.slice(PREFIX.length) : undefined
}

const holdsItems = (kind: BehaviourKind): boolean =>
  kind === 'radioGroup' || kind === 'toggleGroup' || kind === 'accordion'

/** The slot a child of a root has to be in for the behaviour to find it. */
function slotAround(child: TreeChild, kind: BehaviourKind): string | undefined {
  if (typeof child === 'string') return undefined
  const role = rekaRole(child.type)
  if (!role) return undefined
  if ('inside' in role) return role.inside
  const isItem = 'behavesAs' in role && namesComponent(child.props)
  return isItem && holdsItems(kind) ? 'items' : undefined
}

function container(slot: string, kind: BehaviourKind): TreeNode {
  const layout = kind === 'toggleGroup' ? { flex: 'row', gap: 4 } : { flex: 'col', gap: 8 }
  return node(PREFIX + slot, { name: CONTAINER_LABELS[slot] ?? slot, ...layout })
}

/**
 * A root's children with every run of loose tab panels, triggers, or group items gathered in the
 * container the behaviour looks for them in. Containers written in the JSX stay as they are.
 */
export function gatherLooseParts(children: readonly TreeChild[], kind: BehaviourKind): TreeChild[] {
  const gathered: TreeChild[] = []
  let current: { slot: string; frame: TreeNode } | undefined
  for (const child of children) {
    const slot = slotAround(child, kind)
    if (slot === undefined) {
      current = undefined
      gathered.push(child)
      continue
    }
    if (current?.slot !== slot) {
      current = { slot, frame: container(slot, kind) }
      gathered.push(current.frame)
    }
    current.frame.children.push(child)
  }
  return gathered
}
