import type { EditorState } from '@codemirror/state'

import {
  DESIGN_JSX_PROPERTY_ALIASES,
  DESIGN_JSX_STYLE_KEYS,
  designJSXPropertyNames,
  type DesignJSXElement
} from '@kalka/design-jsx'

import type { PatchDraft } from './draft'
import { attributeName, isLiteralAttribute, textOf, type SyntaxNode } from './syntax'

/** The name Design JSX writes for each alias, such as `w` for `width`. */
const CANONICAL_NAMES = new Map<string, string>()
for (const [name, aliases] of Object.entries(DESIGN_JSX_PROPERTY_ALIASES)) {
  for (const alias of aliases) CANONICAL_NAMES.set(alias, name)
}

interface WrittenAttribute {
  node: SyntaxNode
  /** The name the person wrote, which a patch keeps. */
  name: string
}

/**
 * A tag's attributes under the names Design JSX writes, so `width={320}` answers for `w`. Of
 * several names of one property, the one the renderer reads counts.
 */
function writtenAttributes(state: EditorState, tag: SyntaxNode): Map<string, WrittenAttribute> {
  const written = new Map<string, WrittenAttribute>()
  for (const node of tag.getChildren('JSXAttribute')) {
    const name = attributeName(state, node)
    const property = CANONICAL_NAMES.get(name) ?? name
    const names = designJSXPropertyNames(property)
    const other = written.get(property)
    if (!other || names.indexOf(name) < names.indexOf(other.name))
      written.set(property, { node, name })
  }
  return written
}

/** The value in an attribute as Design JSX writes it: 400 in `w={400}`, `#FFF` in `bg="#FFF"`. */
function valueIn(attribute: string): number | string | null {
  const written = attribute.slice(attribute.indexOf('=') + 1)
  const quoted = written.startsWith('"')
  if (!quoted && !written.startsWith('{')) return null
  const inside = written.slice(1, -1)
  if (quoted) return inside
  try {
    const value: unknown = JSON.parse(inside)
    return typeof value === 'number' || typeof value === 'string' ? value : null
  } catch {
    return null
  }
}

/** The entry of a literal `style={{ … }}` that the renderer reads a property from. */
function styleEntry(state: EditorState, tag: SyntaxNode, name: string) {
  if (!Object.hasOwn(DESIGN_JSX_STYLE_KEYS, name)) return null
  const style = tag
    .getChildren('JSXAttribute')
    .find((attribute) => attributeName(state, attribute) === 'style')
  const object = style?.getChild('JSXEscape')?.getChild('ObjectExpression')
  const entries = new Map<string, SyntaxNode>()
  for (const entry of object?.getChildren('Property') ?? []) {
    const key = entry.firstChild ? textOf(state, entry.firstChild).replace(/^["']|["']$/g, '') : ''
    if (!entries.has(key)) entries.set(key, entry)
  }
  for (const { key, px = false } of DESIGN_JSX_STYLE_KEYS[name]) {
    const entry = entries.get(key)
    if (entry) return { entry, px }
  }
  return null
}

/**
 * A value in the format a style entry already has, `400` or `'400px'`. Nothing for one the
 * renderer cannot read there, such as `'50%'`, or a text where a number is written.
 */
function restyle(
  state: EditorState,
  written: SyntaxNode,
  value: number | string,
  px: boolean
): string | null {
  if (written.name === 'Number') return typeof value === 'number' ? String(value) : null
  if (written.name !== 'String') return null
  const text = textOf(state, written)
  const inPixels = text.slice(1, -1).endsWith('px')
  if (px && !inPixels) return null
  const [quote] = text
  const next = px && typeof value === 'number' ? `${value}px` : String(value)
  return quote + next.replaceAll(quote, `\\${quote}`) + quote
}

/** Patches a property written inside `style` rather than as an attribute, if it is there. */
function patchStyle(
  draft: PatchDraft,
  tag: SyntaxNode,
  name: string,
  attribute: string | undefined
): boolean {
  const found = styleEntry(draft.state, tag, name)
  if (!found) return false
  const { entry, px } = found
  const written = entry.lastChild
  const value = attribute === undefined ? null : valueIn(attribute)
  const next = written && value !== null ? restyle(draft.state, written, value, px) : null
  if (written && next !== null) draft.replace(written, next)
  else if (attribute)
    draft.leave({ kind: 'value', from: entry.from, to: entry.to, value: attribute })
  return true
}

/** Removes an attribute with the space before it. */
function removeAttribute(draft: PatchDraft, tag: SyntaxNode, { from, to }: SyntaxNode) {
  const before = textOf(draft.state, { from: tag.from, to: from })
  draft.replace({ from: tag.from + before.trimEnd().length, to })
}

/** Writes the attributes that changed between two descriptions of a layer into its tag. */
export function patchAttributes(
  draft: PatchDraft,
  tag: SyntaxNode,
  base: DesignJSXElement,
  next: DesignJSXElement
) {
  const names = new Set(Object.keys({ ...base.attributes, ...next.attributes }))
  const changed = [...names].filter((name) => base.attributes[name] !== next.attributes[name])
  if (changed.length === 0) return

  const written = writtenAttributes(draft.state, tag)
  const added: string[] = []
  for (const name of changed) {
    const attribute: string | undefined = next.attributes[name]
    const current = written.get(name)
    if (!current) {
      if (!patchStyle(draft, tag, name, attribute) && attribute) added.push(attribute)
    } else if (isLiteralAttribute(current.node)) {
      if (attribute) draft.replace(current.node, current.name + attribute.slice(name.length))
      else removeAttribute(draft, tag, current.node)
    } else if (attribute) {
      const { from, to } = current.node
      draft.leave({ kind: 'value', from, to, value: attribute })
    }
  }
  const last = tag.getChildren('JSXAttribute').at(-1) ?? tag.getChild('JSXIdentifier')
  if (last && added.length > 0) draft.replace({ from: last.to, to: last.to }, ` ${added.join(' ')}`)
}

/** Replaces an element's plain text. Text around expressions or elements is the author's. */
export function patchText(draft: PatchDraft, element: SyntaxNode, text: string | null) {
  const open = element.getChild('JSXOpenTag')
  const close = element.getChild('JSXCloseTag')
  if (!open || !close) return
  for (let child = open.nextSibling; child && child.from < close.from; child = child.nextSibling) {
    if (child.name !== 'JSXText') return
  }
  const content = textOf(draft.state, { from: open.to, to: close.from })
  const from = open.to + content.length - content.trimStart().length
  const to = Math.max(from, open.to + content.trimEnd().length)
  draft.replace({ from, to }, text ?? '')
}
