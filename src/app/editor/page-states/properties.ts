import type { NewHTMLState, SceneNode } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'

/** What the properties people change most in a state are called, by their CSS name. */
export const PROPERTY_NAMES = {
  background: 'background',
  'background-color': 'background',
  color: 'textColor',
  opacity: 'opacity',
  transform: 'transform',
  'border-color': 'borderColor',
  'box-shadow': 'shadow',
  width: 'width',
  height: 'height',
  padding: 'padding',
  gap: 'gap',
  'font-size': 'textSize',
  'border-radius': 'corners',
  display: 'display',
  'flex-direction': 'direction',
  content: 'content',
  outline: 'outline',
  'text-decoration': 'decoration'
} as const

export type NamedProperty = keyof typeof PROPERTY_NAMES

export function isNamed(name: string): name is NamedProperty {
  return Object.hasOwn(PROPERTY_NAMES, name)
}

/** Shorthands and the property that sets the same: a state needs only one of them. */
const SAME: Partial<Record<string, string>> = {
  background: 'background-color',
  'background-color': 'background'
}

const LOOK: NamedProperty[] = [
  'background-color',
  'color',
  'border-color',
  'opacity',
  'transform',
  'box-shadow',
  'text-decoration',
  'outline'
]
const SIZE: NamedProperty[] = [
  'font-size',
  'width',
  'padding',
  'gap',
  'flex-direction',
  'display',
  'background-color',
  'color'
]
const DRAWN: NamedProperty[] = [
  'content',
  'color',
  'background-color',
  'font-size',
  'width',
  'height',
  'border-radius',
  'display'
]

/** The properties to offer for a state that does not set them yet. */
export function offeredProperties(
  when: { media: readonly unknown[]; pseudo: string | null },
  set: readonly string[]
): NamedProperty[] {
  const taken = new Set(set.flatMap((name) => [name, SAME[name] ?? name]))
  const forContent = when.media.length > 0 ? SIZE : LOOK
  return (when.pseudo ? DRAWN : forContent).filter((name) => !taken.has(name))
}

const solid = (layer: SceneNode) =>
  layer.fills.find((fill) => fill.type === 'SOLID' && fill.visible)?.color

/** A value to start a property from: what the layer has, or one whose effect shows. */
export function startingValue(name: NamedProperty, layer: SceneNode): string {
  const own = solid(layer)
  const isText = layer.type === 'TEXT'
  switch (name) {
    case 'background':
    case 'background-color':
      return own && !isText ? colorToCSS(own) : '#e5e5e5'
    case 'color':
    case 'border-color':
      return own && isText ? colorToCSS(own) : '#111111'
    case 'font-size':
      return isText ? `${layer.fontSize}px` : '16px'
    default:
      return STARTS[name]
  }
}

const STARTS = {
  opacity: '0.8',
  transform: 'translateY(-2px)',
  'box-shadow': '0 8px 24px rgb(0 0 0 / 0.16)',
  width: '100%',
  height: '8px',
  padding: '16px',
  gap: '16px',
  'border-radius': '8px',
  display: 'none',
  'flex-direction': 'column',
  content: '"•"',
  outline: '2px solid currentColor',
  'text-decoration': 'underline'
} satisfies Partial<Record<NamedProperty, string>>

/** The first property a pseudo-element is given, without which it draws nothing. */
export const DRAWN_CONTENT: Record<NonNullable<NewHTMLState['pseudo']>, string> = {
  before: '"•"',
  after: '"→"'
}

/** Screens offered to a page that has no widths of its own. */
export const USUAL_SCREENS = [
  { name: 'tablet', query: '(max-width: 900px)', min: null, max: 900 },
  { name: 'phone', query: '(max-width: 600px)', min: null, max: 600 }
] as const

/** Reads `name: value` as typed; null for anything else. */
export function typedProperty(entry: string): { name: string; value: string } | null {
  const [, name, value] = /^\s*(-{0,2}[a-z][\w-]*)\s*:\s*([^;]+?)\s*;?\s*$/i.exec(entry) ?? []
  return name && value ? { name: name.startsWith('--') ? name : name.toLowerCase(), value } : null
}

const QUOTED = /^(["'])([^"'\\]*)\1$/
/** What `content` may be besides text in quotes: `none`, `attr(title)`, `"a" counter(b)`. */
const CONTENT_CODE = /^(?:none|normal|[a-z-]+\(.*\)|.*["'].*)$/i

/** A property's value as it is typed: the text of a `content` goes without its quotes. */
export function valueToType(name: string, value: string): string {
  const text = name === 'content' ? QUOTED.exec(value)?.[2] : undefined
  return text && !CONTENT_CODE.test(text) ? text : value
}

/** The CSS for what was typed. */
export function typedValue(name: string, entry: string): string {
  const value = entry.trim()
  if (name !== 'content' || CONTENT_CODE.test(value)) return value
  return `"${value.replaceAll('\\', '\\\\')}"`
}
