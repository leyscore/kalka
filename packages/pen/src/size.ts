import type { LayoutSizing } from '@kalka/scene-graph'

import type { PenNode, PenValue } from './document'
import { isVarRef, type PenVariables } from './variables'

export interface PenSize {
  value: number
  sizing: LayoutSizing
  /** What `fit_content(N)` is when there is no content to fit. */
  whenEmpty?: number
}

/** `hug_content` is how older files say `fit_content`. */
const BEHAVIOR = /^(?:(fill_container)|fit_content|hug_content)(?:\((.*)\))?$/s

/** A side of a node: a number, a variable, or how it follows its container or content. */
export function parseSize(
  size: PenValue | undefined,
  fallback: number,
  variables?: PenVariables
): PenSize {
  const fixed = (value: number): PenSize => ({ value, sizing: 'FIXED' })
  if (typeof size !== 'string') return fixed(size ?? fallback)
  const behavior = BEHAVIOR.exec(size)
  if (behavior) {
    const [, fills, given] = behavior as Array<string | undefined>
    const sizing = fills ? 'FILL' : 'HUG'
    if (given === undefined) return { value: fallback, sizing }
    const value = given.trim() === '' ? Number.NaN : Number(given)
    if (!Number.isFinite(value)) return fixed(fallback)
    return fills ? { value, sizing } : { value, sizing, whenEmpty: value }
  }
  if (variables && isVarRef(size)) return fixed(variables.number(size))
  const value = Number(size)
  return fixed(Number.isFinite(value) ? value : fallback)
}

export function isTextNode({ type }: PenNode): boolean {
  return type === 'text' || type === 'icon_font'
}

const SHAPE_SIZE = 100
const TEXT_HEIGHT = 20

/** Both sides of a node, whose omitted ones fit the content when the node lays out children. */
export function nodeSize(node: PenNode, laysOut: boolean, variables: PenVariables) {
  const isText = isTextNode(node)
  const width = parseSize(node.width, isText ? TEXT_HEIGHT : SHAPE_SIZE, variables)
  const height = parseSize(node.height, isText ? TEXT_HEIGHT : SHAPE_SIZE, variables)
  if (isText && node.width === undefined) width.value = 0
  if (laysOut && node.width === undefined) width.sizing = 'HUG'
  if (laysOut && node.height === undefined) height.sizing = 'HUG'
  return { width, height }
}
