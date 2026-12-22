import * as v from 'valibot'

import {
  CODE_SYNTAX_PLATFORMS,
  ROOT_FONT_SIZE_PX,
  TOKEN_UNITS,
  VARIABLE_SCOPES,
  type CodeSyntaxPlatform,
  type Color,
  type TokenUnit,
  type VariableScope,
  type VariableType
} from '@kalka/scene-graph'
import { parseDisplayableColor } from '@kalka/scene-graph/color'
import { parseCSSNumber } from '@kalka/scene-graph/css'

import type { ReadToken } from './document'
import { kalkaExtension } from './types'

/** The path a `{group.token}` value refers to; null for any other value. */
export function referencePath(value: unknown): string[] | null {
  const inner = typeof value === 'string' ? /^\{([^{}]+)\}$/.exec(value)?.[1] : undefined
  return inner?.split('.') ?? null
}

// --- Values ---

/** How CSS opens a color of each space DTCG names, up to its alpha. */
const COLOR_SPACES = new Map<string, (x: string, y: string, z: string) => string>([
  // DTCG stores the parts of HSL and HWB CSS writes as percentages as plain numbers.
  ['hsl', (h, s, l) => `hsl(${h} ${s}% ${l}%`],
  ['hwb', (h, w, b) => `hwb(${h} ${w}% ${b}%`]
])
for (const space of ['lab', 'lch', 'oklab', 'oklch']) {
  COLOR_SPACES.set(space, (x, y, z) => `${space}(${x} ${y} ${z}`)
}
for (const space of [
  'srgb',
  'srgb-linear',
  'display-p3',
  'a98-rgb',
  'prophoto-rgb',
  'rec2020',
  'xyz-d65',
  'xyz-d50'
]) {
  COLOR_SPACES.set(space, (x, y, z) => `color(${space} ${x} ${y} ${z}`)
}

const ComponentSchema = v.union([v.number(), v.literal('none')])
const ColorSchema = v.object({
  colorSpace: v.string(),
  components: v.tuple([ComponentSchema, ComponentSchema, ComponentSchema]),
  alpha: v.optional(v.number(), 1),
  hex: v.optional(v.string())
})

/**
 * A color in sRGB, from the object DTCG 2025.10 writes or the CSS color earlier drafts did. A
 * space CSS does not name reads by the hex code beside it.
 */
export function decodeColor(value: unknown): Color | null {
  if (typeof value === 'string') return parseDisplayableColor(value)
  const parsed = v.safeParse(ColorSchema, value)
  if (!parsed.success) return null
  const { colorSpace, components, alpha, hex } = parsed.output
  const [x, y, z] = components.map(String)
  const opening = COLOR_SPACES.get(colorSpace)?.(x, y, z)
  if (opening) return parseDisplayableColor(`${opening} / ${alpha})`)
  return hex ? parseDisplayableColor(hex) : null
}

const LengthSchema = v.object({ value: v.number(), unit: v.picklist(['px', 'rem']) })

/** A length in canvas pixels, and the unit it was written in. */
export function decodeDimension(value: unknown): { value: number; unit: TokenUnit } | null {
  if (typeof value === 'string') {
    const px = parseCSSNumber(value)
    return px === null ? null : { value: px, unit: value.trim().endsWith('rem') ? 'rem' : 'px' }
  }
  const parsed = v.safeParse(LengthSchema, value)
  if (!parsed.success) return null
  const { value: length, unit } = parsed.output
  return { value: unit === 'rem' ? length * ROOT_FONT_SIZE_PX : length, unit }
}

/** The names DTCG gives each weight. */
const WEIGHT_NAMES: ReadonlyArray<readonly [number, ...string[]]> = [
  [100, 'thin', 'hairline'],
  [200, 'extra-light', 'ultra-light'],
  [300, 'light'],
  [400, 'normal', 'regular', 'book'],
  [500, 'medium'],
  [600, 'semi-bold', 'demi-bold'],
  [700, 'bold'],
  [800, 'extra-bold', 'ultra-bold'],
  [900, 'black', 'heavy'],
  [950, 'extra-black', 'ultra-black']
]

export function decodeFontWeight(value: unknown): number | null {
  if (typeof value === 'number') return value >= 1 && value <= 1000 ? value : null
  if (typeof value !== 'string') return null
  const name = value.toLowerCase()
  return WEIGHT_NAMES.find(([, ...names]) => names.includes(name))?.[0] ?? null
}

/** The family a font token prefers, whether it names one or a list to fall back through. */
export function decodeFontFamily(value: unknown): string | null {
  const preferred: unknown = Array.isArray(value) ? value[0] : value
  return (typeof preferred === 'string' && preferred.trim()) || null
}

// --- Tokens as variables ---

type LiteralValue = Color | number | string | boolean

/** A value as its type reads it, and the unit it was written in when it has one. */
interface Literal {
  value: LiteralValue
  unit?: TokenUnit
}

/** What a variable takes from a token: a value of its own, or the variable to follow. */
export type DecodedValue =
  | { kind: 'literal'; value: LiteralValue }
  | { kind: 'alias'; path: readonly string[]; collection?: string; name?: string }

export interface DecodedVariable {
  /** Undefined for a reference without a type, which has the type of what it refers to. */
  type: VariableType | undefined
  value: DecodedValue
  unit?: TokenUnit
  expression?: string
  scopes?: VariableScope[]
  codeSyntax?: Partial<Record<CodeSyntaxPlatform, string>>
  hiddenFromPublishing?: boolean
  description?: string
  /**
   * Whether Kalka wrote the token. The fields above are then all a variable has, so one the
   * token lacks clears the variable's; another tool's token says nothing about them.
   */
  own: boolean
}

/** Why a token cannot be a variable. */
export type DecodeFailure = 'unsupported-type' | 'invalid-value'

/** How tokens of one `$type` become variables. */
interface TokenKind {
  variable: VariableType
  read: (value: unknown) => Literal | null
  /** What such a variable can be used for, unless the token says. */
  scopes?: readonly VariableScope[]
}

/** A reader for values `decode` returns bare, without a unit. */
function bare(decode: (value: unknown) => LiteralValue | null): TokenKind['read'] {
  return (value) => {
    const decoded = decode(value)
    return decoded === null ? null : { value: decoded }
  }
}

function matching(schema: v.GenericSchema<unknown, Literal>): TokenKind['read'] {
  return (value) => {
    const parsed = v.safeParse(schema, value)
    return parsed.success ? parsed.output : null
  }
}

const DurationSchema = v.object({ value: v.number(), unit: v.picklist(['ms', 's']) })
const isNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value)

const TOKEN_KINDS = new Map<string, TokenKind>([
  ['color', { variable: 'COLOR', read: bare(decodeColor) }],
  ['dimension', { variable: 'FLOAT', read: decodeDimension }],
  ['duration', { variable: 'FLOAT', read: matching(DurationSchema) }],
  [
    'number',
    { variable: 'FLOAT', read: bare((value) => (isNumber(value) ? Number(value) : null)) }
  ],
  ['fontWeight', { variable: 'FLOAT', read: bare(decodeFontWeight), scopes: ['FONT_STYLE'] }],
  ['fontFamily', { variable: 'STRING', read: bare(decodeFontFamily), scopes: ['FONT_FAMILY'] }],
  ['string', { variable: 'STRING', read: bare((it) => (typeof it === 'string' ? it : null)) }],
  ['boolean', { variable: 'BOOLEAN', read: bare((it) => (typeof it === 'boolean' ? it : null)) }]
])

/** A boolean as Figma exports one: a `number` that says it is a boolean, and holds 0 or 1. */
const FIGMA_BOOLEAN: TokenKind = {
  variable: 'BOOLEAN',
  read: bare((value) => {
    if (typeof value === 'boolean') return value
    return value === 0 || value === 1 ? value === 1 : null
  })
}

function kindOf({ type = '', extensions }: ReadToken): TokenKind | undefined {
  const isBoolean = type === 'number' && extensions['com.figma.type'] === 'boolean'
  return isBoolean ? FIGMA_BOOLEAN : TOKEN_KINDS.get(type)
}

const VariableFieldsSchema = v.object({
  unit: v.optional(v.picklist(TOKEN_UNITS)),
  expression: v.optional(v.string()),
  scopes: v.optional(v.array(v.picklist(VARIABLE_SCOPES))),
  codeSyntax: v.optional(v.record(v.picklist(CODE_SYNTAX_PLATFORMS), v.string())),
  hiddenFromPublishing: v.optional(v.boolean())
})
/** Which variable a reference is to, by name, as Figma exports one to another collection. */
const FigmaAliasSchema = v.object({
  targetVariableName: v.optional(v.string()),
  targetVariableSetName: v.optional(v.string())
})

function alias(path: string[], { extensions }: ReadToken): DecodedValue {
  const parsed = v.safeParse(FigmaAliasSchema, extensions['com.figma.aliasData'])
  const named = parsed.success ? parsed.output : {}
  return {
    kind: 'alias',
    path,
    collection: named.targetVariableSetName,
    name: named.targetVariableName
  }
}

/** Milliseconds in each unit of time, to go from one to the other. */
const MILLISECONDS: Partial<Record<TokenUnit, number>> = { ms: 1, s: 1000 }

/**
 * A value in the unit its variable has. A time is written in seconds because Figma requires it,
 * and goes back into a variable that holds milliseconds.
 */
function inUnit({ value, unit: from }: Literal, to: TokenUnit | undefined): LiteralValue {
  const written = from && MILLISECONDS[from]
  const held = to && MILLISECONDS[to]
  if (typeof value !== 'number' || !written || !held || written === held) return value
  const converted = written > held ? value * written : value / held
  return Number(converted.toPrecision(12))
}

/** What a token holds, in the unit its variable has; null when it is not of its type. */
function decodeValue(
  token: ReadToken,
  kind: TokenKind | undefined,
  unit: TokenUnit | undefined
): { value: DecodedValue; unit?: TokenUnit } | null {
  const reference = referencePath(token.value)
  if (reference) return { value: alias(reference, token), unit }
  const literal = kind?.read(token.value)
  if (!literal) return null
  // A length is in pixels unless something says otherwise.
  const held = unit ?? (literal.unit === 'px' ? undefined : literal.unit)
  return { value: { kind: 'literal', value: inUnit(literal, held) }, unit: held }
}

/** The variable a token describes, or why there is none. */
export function decodeVariableToken(token: ReadToken): DecodedVariable | DecodeFailure {
  const kind = kindOf(token)
  // Only a reference can leave its type to what it refers to.
  if (!kind && (token.type !== undefined || !referencePath(token.value))) return 'unsupported-type'
  const parsed = v.safeParse(VariableFieldsSchema, kalkaExtension(token.extensions))
  const fields = parsed.success ? parsed.output : {}
  const decoded = decodeValue(token, kind, fields.unit)
  if (!decoded) return 'invalid-value'
  return {
    type: kind?.variable,
    value: decoded.value,
    unit: kind?.variable === 'FLOAT' ? decoded.unit : undefined,
    expression: fields.expression,
    scopes: fields.scopes ?? (kind?.scopes && [...kind.scopes]),
    codeSyntax: fields.codeSyntax,
    hiddenFromPublishing: fields.hiddenFromPublishing,
    description: token.description,
    own: parsed.success
  }
}
