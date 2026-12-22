import { isPlainObject } from 'es-toolkit/predicate'

import {
  angularGradient,
  backgroundBlur,
  defineVars,
  designVar,
  diamondGradient,
  dropShadow,
  foregroundBlur,
  gradient,
  innerShadow,
  layerBlur,
  linearGradient,
  radialGradient,
  solid,
  type DesignJSXProgram,
  type TreeNode
} from '@kalka/design-jsx'

import type { DesignJSXHelperCall } from './types'

type LineOffsets = DesignJSXProgram['lineOffsets']
type Fields = Record<string, unknown>

/** An element as the sandbox sends it; the validator has not looked at what `source` holds. */
type SandboxElement = Pick<TreeNode, 'type' | 'props'> & { children: unknown[]; source?: unknown }

const gradients = { gradient, linearGradient, radialGradient, angularGradient, diamondGradient }
const effects = { dropShadow, innerShadow, layerBlur, backgroundBlur, foregroundBlur }

/** What a program's helper calls run, back in the app: the sandbox only notes them. */
const helpers: Fields = { solid, ...gradients, ...effects, designVar, defineVars }

function isElement(value: unknown): value is SandboxElement {
  return (
    isPlainObject(value) &&
    Array.isArray(value.children) &&
    isPlainObject(value.props) &&
    typeof value.type === 'string'
  )
}

function isHelperCall(value: Fields): value is Fields & DesignJSXHelperCall {
  return typeof value.__kalkaHelper === 'string' && Array.isArray(value.args)
}

/** A property's value, with every helper call in it made. */
function resolve(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(resolve)
  if (!isPlainObject(value)) return value
  if (!isHelperCall(value)) return resolveFields(value)
  const { __kalkaHelper: name, args } = value
  const helper = Object.hasOwn(helpers, name) ? helpers[name] : undefined
  if (typeof helper !== 'function') throw new TypeError(`Unknown Design JSX helper "${name}".`)
  return (helper as (...args: unknown[]) => unknown)(...args.map(resolve))
}

function resolveFields(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, resolve(value)]))
}

/** The line in the person's code, from one in the chunk of it the element was written in. */
function lineOf(source: unknown, offsets: LineOffsets): number | undefined {
  if (!Array.isArray(source) || source.length !== 2) return undefined
  const [chunk, line] = source as unknown[]
  if (typeof line !== 'number') return undefined
  return chunk === 'statements' || chunk === 'expression' ? offsets[chunk] + line : undefined
}

function toTree(value: unknown, offsets?: LineOffsets): TreeNode {
  if (!isElement(value)) throw new Error('Design JSX must return an Kalka element.')
  const { type, props, source } = value
  const line = offsets && lineOf(source, offsets)
  return {
    type,
    props: resolveFields(props),
    children: value.children.map((child) => {
      if (typeof child === 'string' || typeof child === 'number') return `${child}`
      return toTree(child, offsets)
    }),
    ...(line !== undefined && { source: { line } })
  }
}

/**
 * The layer trees of a program's output. `validateDesignJSXOutput` comes first: it bounds the
 * depth this recursion reaches.
 */
export function convertDesignJSXRoots(roots: unknown[], lineOffsets?: LineOffsets): TreeNode[] {
  return roots.map((root) => toTree(root, lineOffsets))
}
