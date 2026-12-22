import { isEqual } from 'es-toolkit/predicate'
import type { ComputedRef } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'

/** Stands for a field's value where the selected layers do not agree on one. */
export const MIXED = Symbol('mixed')
export type MixedValue<T> = T | typeof MIXED

/** The selected layers and their value for a field, or MIXED where they differ. */
export interface MergedNodeSelection {
  nodes: ComputedRef<SceneNode[]>
  merged: <K extends keyof SceneNode>(key: K) => MixedValue<SceneNode[K]>
}

/** The value every layer reads, or MIXED when they differ or there is no layer. */
export function sharedValue<T>(nodes: readonly SceneNode[], read: (node: SceneNode) => T) {
  const [first, ...others] = new Set(nodes.map(read))
  return nodes.length === 0 || others.length > 0 ? MIXED : first
}

/** Whether layers hold different lists, comparing what is in them. */
export function isNodeArrayMixed(nodes: SceneNode[], key: keyof SceneNode): boolean {
  return nodes.some((node) => node !== nodes[0] && !isEqual(node[key], nodes[0][key]))
}
