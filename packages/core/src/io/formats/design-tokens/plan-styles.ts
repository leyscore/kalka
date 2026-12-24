import { isEqual, isPlainObject } from 'es-toolkit/predicate'
import * as v from 'valibot'

import {
  getSharedStyles,
  type Color,
  type Effect,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { tryParseFigmaEffects } from '#core/figma-api/effects'

import {
  decodeColor,
  decodeDimension,
  decodeFontFamily,
  decodeFontWeight,
  referencePath
} from './decode'
import type { ReadToken } from './document'
import type { AliasTarget, ImportSkip, ResolvedReference } from './plan'
import type { DesignTokenBundle } from './read'
import {
  isVisibleShadow,
  shadowTokenValue,
  TEXT_BINDINGS,
  type TEXT_STYLE_FIELDS,
  typographyValue,
  type TextBinding
} from './styles'
import { kalkaExtension } from './types'

export interface PlannedStyle {
  kind: 'TEXT' | 'EFFECT'
  name: string
  /** The style to update; null to make one. */
  existingNodeId: string | null
  fields: Partial<SceneNode>
  /** The variables that set a text style's fields. */
  bindings: Partial<Record<TextBinding, AliasTarget>>
}

/** What the references in a style's token lead to. */
export interface StyleReferences {
  /** A value, for fields a style holds itself. */
  resolve: (path: readonly string[]) => ResolvedReference | undefined
  /** A variable, for fields one can set. */
  alias: (path: readonly string[]) => AliasTarget | undefined
}

/** A field of a token's value, read as `decode` does whether it is there or behind a reference. */
function field<T>(
  value: unknown,
  { resolve }: StyleReferences,
  decode: (value: unknown) => T | null
): T | null {
  const path = referencePath(value)
  if (!path) return decode(value)
  const found = resolve(path)
  return found ? decode(found.kind === 'token' ? found.token.value : found.value) : null
}

const plainNumber = (value: unknown) => (typeof value === 'number' ? value : null)

/** A length in pixels; variables hold theirs as a bare number. */
const pixels = (value: unknown) => plainNumber(value) ?? decodeDimension(value)?.value ?? null

// --- Text styles ---

/** How each field a text style sets reads back. */
const TEXT_FIELDS = {
  fontFamily: v.string(),
  fontSize: v.number(),
  fontWeight: v.number(),
  letterSpacing: v.number(),
  lineHeight: v.nullable(v.number()),
  italic: v.boolean(),
  textCase: v.picklist(['ORIGINAL', 'UPPER', 'LOWER', 'TITLE']),
  textDecoration: v.picklist(['NONE', 'UNDERLINE', 'STRIKETHROUGH'])
} satisfies Record<(typeof TEXT_STYLE_FIELDS)[number], v.GenericSchema>

const KeptTextSchema = v.object({
  text: v.object(TEXT_FIELDS),
  bindings: v.optional(v.record(v.string(), v.string()), {})
})

/**
 * The exact fields Kalka kept with a typography token, and whether the token's value still says
 * the same. Other tools leave the extension alone when they change the value, so once the two
 * differ the value is what someone meant.
 */
function keptText({ value, extensions }: ReadToken) {
  const kept = v.safeParse(KeptTextSchema, kalkaExtension(extensions))
  if (!kept.success) return null
  const { text, bindings } = kept.output
  return { text, bindings, isCurrent: isEqual(value, typographyValue(text, bindings)) }
}

/** Text fields from a token's value alone; null without a font and a size. */
function writtenText(value: unknown, references: StyleReferences): Partial<SceneNode> | null {
  if (!isPlainObject(value)) return null
  const read = <T>(name: string, decode: (value: unknown) => T | null) =>
    field(value[name], references, decode)
  const fontFamily = read('fontFamily', decodeFontFamily)
  const fontSize = read('fontSize', pixels)
  if (fontFamily === null || fontSize === null) return null
  // DTCG has line height as a multiple of the font size; some tools write a length.
  const multiple = read('lineHeight', plainNumber)
  return {
    fontFamily,
    fontSize,
    fontWeight: read('fontWeight', decodeFontWeight) ?? 400,
    lineHeight: multiple === null ? read('lineHeight', pixels) : multiple * fontSize,
    letterSpacing: read('letterSpacing', pixels) ?? 0
  }
}

function textBindings(
  written: Record<string, unknown>,
  { alias }: StyleReferences
): PlannedStyle['bindings'] {
  const bindings: PlannedStyle['bindings'] = {}
  for (const name of TEXT_BINDINGS) {
    const path = referencePath(written[name])
    const variable = path && alias(path)
    if (variable) bindings[name] = variable
  }
  return bindings
}

type StyleContent = Pick<PlannedStyle, 'fields' | 'bindings'>

function textStyle(token: ReadToken, references: StyleReferences): StyleContent | null {
  const kept = keptText(token)
  if (kept?.isCurrent) {
    return { fields: { ...kept.text }, bindings: textBindings(kept.bindings, references) }
  }
  const written = writtenText(token.value, references)
  if (!written) return null
  // Italics, decoration, and case have no place in the value, so those kept still hold.
  const fields = { ...kept?.text, ...written }
  const value = isPlainObject(token.value) ? token.value : {}
  return { fields, bindings: textBindings(value, references) }
}

// --- Effect styles ---

/** How deep shadow tokens can refer to each other, in case they lead back to themselves. */
const MAX_DEPTH = 16

/** A color as a token writes it, or as a variable a reference leads to holds it. */
function shadowColor(value: unknown): Color | null {
  const isHeld = isPlainObject(value) && typeof value.r === 'number'
  return isHeld ? (value as Color) : decodeColor(value)
}

/** One shadow, or all those of the token it refers to; null when any of it does not read. */
function shadowsOf(entry: unknown, references: StyleReferences, depth: number): Effect[] | null {
  const path = referencePath(entry)
  if (path) {
    const found = depth < MAX_DEPTH ? references.resolve(path) : undefined
    return found?.kind === 'token' ? shadowList(found.token.value, references, depth + 1) : null
  }
  if (!isPlainObject(entry)) return null
  const color = field(entry.color, references, shadowColor)
  if (!color) return null
  const length = (name: string) => field(entry[name], references, pixels) ?? 0
  const shadow: Effect = {
    type: entry.inset === true ? 'INNER_SHADOW' : 'DROP_SHADOW',
    color,
    offset: { x: length('offsetX'), y: length('offsetY') },
    radius: length('blur'),
    spread: length('spread'),
    visible: true,
    blendMode: 'NORMAL'
  }
  return [shadow]
}

function shadowList(value: unknown, references: StyleReferences, depth = 0): Effect[] | null {
  const shadows: Effect[] = []
  for (const entry of Array.isArray(value) ? value : [value]) {
    const read = shadowsOf(entry, references, depth)
    if (!read) return null
    shadows.push(...read)
  }
  return shadows.length > 0 ? shadows : null
}

/**
 * Puts shadows changed in another tool where the style had visible ones. What a token cannot
 * hold, such as blurs and hidden shadows, stays where it was; shadows left over go last.
 */
function withShadows(kept: readonly Effect[], shadows: readonly Effect[]): Effect[] {
  const rest = [...shadows]
  const effects = kept.flatMap((effect) => (isVisibleShadow(effect) ? rest.splice(0, 1) : effect))
  return [...effects, ...rest]
}

const KeptEffectsSchema = v.object({ effects: v.array(v.unknown()) })

function effectStyle(token: ReadToken, references: StyleReferences): StyleContent | null {
  const parsed = v.safeParse(KeptEffectsSchema, kalkaExtension(token.extensions))
  const kept = parsed.success ? tryParseFigmaEffects(parsed.output.effects) : null
  // As for text, the exact effects hold for as long as the value agrees with them.
  if (kept && isEqual(token.value, shadowTokenValue(kept))) {
    return { fields: { effects: kept }, bindings: {} }
  }
  const shadows = shadowList(token.value, references)
  if (!shadows) return null
  return { fields: { effects: kept ? withShadows(kept, shadows) : shadows }, bindings: {} }
}

// --- Planning ---

/** The composite tokens that make styles; Kalka has nothing for the others. */
const STYLES = {
  typography: { kind: 'TEXT', read: textStyle },
  shadow: { kind: 'EFFECT', read: effectStyle }
} as const

/** The text and effect styles that typography and shadow tokens make, or update by name. */
export function planStyles(
  graph: SceneGraph,
  { composites }: DesignTokenBundle,
  references: StyleReferences
): { styles: PlannedStyle[]; skipped: ImportSkip[] } {
  const existing = {
    TEXT: getSharedStyles(graph, 'text'),
    EFFECT: getSharedStyles(graph, 'effect')
  }
  const styles: PlannedStyle[] = []
  const skipped: ImportSkip[] = []
  for (const token of composites) {
    const { name, type } = token
    if (type !== 'typography' && type !== 'shadow') {
      skipped.push({ name, collection: undefined, reason: 'unsupported-type' })
      continue
    }
    const { kind, read } = STYLES[type]
    const content = read(token, references)
    if (!content) {
      skipped.push({ name, collection: undefined, reason: 'invalid-value' })
      continue
    }
    const match = existing[kind].find((style) => style.name === name)
    styles.push({ kind, name, existingNodeId: match?.nodeId ?? null, ...content })
  }
  return { styles, skipped }
}
