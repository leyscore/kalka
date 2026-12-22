/** JSX straight into design nodes, with no framework in between. */
import { parseStyleDeclarations } from '#dom-css/import/declarations'
import type {
  DesignDocument,
  DesignElement,
  DesignNode,
  DesignStyleDeclaration
} from '#dom-css/types'

export const Fragment = Symbol.for('kalka.dom-css.fragment')

/** Anything JSX lets stand between two tags. Nothing is drawn for `null`, `undefined` and booleans. */
export type JSXChild = DesignNode | JSXChild[] | string | number | boolean | null | undefined

export type JSXStyleValue = string | number | null | undefined
export type JSXStyleObject = Record<string, JSXStyleValue>
/** The way HTML writes a style, or the way React does. */
export type JSXStyleInput = string | JSXStyleObject

export interface JSXElementProps {
  [attribute: string]: unknown
  class?: string
  className?: string
  style?: JSXStyleInput
  children?: JSXChild
  key?: string | number
}

/** A tag, a component, or a fragment. */
export type JSXTag = string | typeof Fragment | ((props: JSXElementProps) => JSXChild)

const isNone = (value: unknown): value is null | undefined => value === null || value === undefined

function readStyle(style: JSXStyleInput): DesignStyleDeclaration {
  if (typeof style === 'string') return parseStyleDeclarations(style)
  const declared: DesignStyleDeclaration = {}
  for (const [name, value] of Object.entries(style)) {
    if (isNone(value) || value === '') continue
    // `backgroundColor`, but a custom property is already as CSS has it.
    const property = name.startsWith('--')
      ? name
      : name.replaceAll(/[A-Z]/g, (capital) => `-${capital.toLowerCase()}`)
    declared[property] = String(value)
  }
  return declared
}

/** Props that are not attributes: those with a place of their own, and event handlers. */
const NOT_ATTRIBUTE = /^(?:children|class|className|key|style|on.*)$/s

function readAttributes(props: JSXElementProps): DesignElement['attrs'] {
  const classes = props.class ?? props.className
  const attrs: DesignElement['attrs'] = classes ? { class: classes } : {}
  for (const [name, value] of Object.entries(props)) {
    if (NOT_ATTRIBUTE.test(name)) continue
    // As in HTML, `disabled` alone is on, and `disabled={false}` is not there.
    if (value === true) attrs[name] = ''
    else if (['string', 'number', 'bigint'].includes(typeof value)) attrs[name] = String(value)
  }
  return attrs
}

/** Flattens children into nodes, words and numbers into text. */
export function normalizeJSXChildren(child: JSXChild): DesignNode[] {
  if (Array.isArray(child)) return child.flatMap(normalizeJSXChildren)
  if (isNone(child) || typeof child === 'boolean') return []
  return [typeof child === 'object' ? child : { type: 'text', text: String(child) }]
}

/** What the compiler turns each tag into. A component or a fragment may give several nodes. */
export function jsx(tag: JSXTag, props: JSXElementProps = {}): DesignNode | DesignNode[] {
  if (typeof tag === 'function') return normalizeJSXChildren(tag(props))
  const children = normalizeJSXChildren(props.children)
  if (tag === Fragment) return children
  const inlineStyle = props.style ? readStyle(props.style) : {}
  return {
    type: 'element',
    tagName: tag,
    attrs: readAttributes(props),
    inlineStyle: Object.keys(inlineStyle).length > 0 ? inlineStyle : undefined,
    children
  }
}

/** The compiler calls this one for several children, which here makes no difference. */
export const jsxs = jsx

export function jsxDocument(input: JSXChild): DesignDocument {
  return { type: 'document', children: normalizeJSXChildren(input) }
}

/** The names TypeScript looks for to check JSX written for this runtime. */
export namespace JSX {
  export type Element = ReturnType<typeof jsx>
  export interface ElementChildrenAttribute {
    children: unknown
  }
  /** Any tag, since custom elements and SVG are as good as the rest. */
  export type IntrinsicElements = Record<string, JSXElementProps>
}
