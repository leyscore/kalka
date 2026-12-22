import { pick } from 'es-toolkit'
import * as v from 'valibot'

import {
  EFFECT_BINDING_PROPERTIES,
  effectBindingField,
  type BlendMode,
  type Effect,
  type EffectBindingProperty
} from '@kalka/scene-graph'
import { WHITE } from '@kalka/scene-graph/constants'

import { TRANSPARENT } from '#core/constants'

import { PAINT_BLEND_MODES } from './blend-modes'

/** `PASS_THROUGH` is for layers, but Figma takes it on effects too. */
const BLEND_MODES: BlendMode[] = [...PAINT_BLEND_MODES, 'PASS_THROUGH']

/** Effect kinds Figma's plugin API accepts that Kalka does not model yet. */
const UNSUPPORTED_EFFECT_TYPES: ReadonlySet<unknown> = new Set(['SHADER'])

// Figma rejects Infinity as well as NaN ("Number must be finite").
const finite = v.pipe(v.number(), v.finite())
const nonNegative = v.pipe(finite, v.minValue(0))
const unit = v.pipe(nonNegative, v.maxValue(1))

const color = v.strictObject({ r: unit, g: unit, b: unit, a: unit })
const point = v.strictObject({ x: finite, y: finite })
const blendMode = v.picklist(BLEND_MODES)

const alias = v.optional(v.object({ type: v.literal('VARIABLE_ALIAS'), id: v.string() }))
// A shadow binds its colour, blur, spread and offsets; a blur only its radius.
const boundVariables = v.optional(
  v.strictObject({ color: alias, radius: alias, spread: alias, offsetX: alias, offsetY: alias })
)

/** An effect's shape: its own fields, and what Figma puts on every effect. */
function shape<
  const Type extends string,
  const Fields extends v.ObjectEntries = Record<never, never>
>(types: readonly [Type, ...Type[]], fields: Fields) {
  const type = v.picklist(types)
  return v.strictObject({ type, ...fields, visible: v.boolean(), boundVariables })
}

const cast = { color, offset: point, radius: nonNegative, spread: v.optional(finite), blendMode }
const ramp = { startRadius: v.optional(nonNegative), startOffset: v.optional(point) }
const grain = { noiseSize: nonNegative, density: unit, blendMode: v.optional(blendMode) }
const light = { lightIntensity: unit, lightAngle: finite, refraction: unit, dispersion: unit }

const effectSchema = v.variant('type', [
  shape(['DROP_SHADOW'], { ...cast, showShadowBehindNode: v.optional(v.boolean()) }),
  shape(['INNER_SHADOW'], cast),
  shape(['LAYER_BLUR', 'BACKGROUND_BLUR'], {
    radius: nonNegative,
    blurType: v.optional(v.picklist(['NORMAL', 'PROGRESSIVE']), 'NORMAL'),
    ...ramp,
    endOffset: v.optional(point)
  }),
  shape(['NOISE'], {
    noiseType: v.picklist(['MONOTONE', 'DUOTONE', 'MULTITONE']),
    color,
    ...grain,
    secondaryColor: v.optional(color),
    opacity: v.optional(unit)
  }),
  shape(['TEXTURE'], {
    noiseSize: nonNegative,
    clipToShape: v.boolean(),
    radius: nonNegative
  }),
  shape(['GLASS'], { ...light, depth: nonNegative, radius: nonNegative })
])

const effectsSchema = v.array(effectSchema)

/** An effect as a script writes it, checked: optional parts not yet filled in. */
type ParsedEffect = v.InferOutput<typeof effectSchema>

type ParsedOf<Type extends ParsedEffect['type'], Effects = ParsedEffect> = Effects extends {
  type: infer Types
}
  ? Type extends Types
    ? Effects
    : never
  : never
type FigmaColor = ParsedOf<'NOISE'>['color']

type FigmaBlur = Pick<ParsedOf<'LAYER_BLUR'>, 'type' | 'radius' | 'visible' | 'boundVariables'>
type FigmaNoise = Omit<ParsedOf<'NOISE'>, 'noiseType' | 'secondaryColor' | 'opacity'> & {
  blendMode: BlendMode
}

/**
 * An effect as Figma's plugin API reads it (`Effect` in `@figma/plugin-typings`): what a script
 * may write, with the optional parts filled in and only those its kind has.
 */
export type FigmaEffect =
  | ParsedOf<'DROP_SHADOW' | 'INNER_SHADOW' | 'TEXTURE' | 'GLASS'>
  | (FigmaBlur & ({ blurType: 'NORMAL' } | ReturnType<typeof progression>))
  | (FigmaNoise &
      (
        | { noiseType: 'MONOTONE' }
        | { noiseType: 'DUOTONE'; secondaryColor: FigmaColor }
        | { noiseType: 'MULTITONE'; opacity: number }
      ))

type Checked = { effects: Effect[] } | { problem: string }

/** Checks a script's effects against Figma's shapes and turns them into the document's. */
function check(value: unknown): Checked {
  const effects: ReadonlyArray<{ type?: unknown } | null> = Array.isArray(value) ? value : []
  for (const [at, effect] of effects.entries()) {
    if (!UNSUPPORTED_EFFECT_TYPES.has(effect?.type)) continue
    return { problem: `${String(effect?.type)} effects are not supported at [${at}].type` }
  }
  const { success, output, issues } = v.safeParse(effectsSchema, value)
  if (success) return { effects: output.map(toSceneEffect) }
  const [{ message, path = [] }] = issues
  const place = path.map(({ key }) => (typeof key === 'number' ? `[${key}]` : `.${String(key)}`))
  return { problem: `${message} at ${place.join('') || 'effects'}` }
}

/** A script's effects as the document's, or the first problem, as Figma's setter throws it. */
export function parseFigmaEffects(value: unknown): Effect[] {
  const checked = check(value)
  if ('effects' in checked) return checked.effects
  throw new Error(`Property "effects" failed validation: ${checked.problem}`)
}

/** As `parseFigmaEffects`, with null for effects Figma would refuse. */
export function tryParseFigmaEffects(value: unknown): Effect[] | null {
  const checked = check(value)
  return 'effects' in checked ? checked.effects : null
}

/** What every effect holds in a document, for the kinds whose Figma shape leaves some of it out. */
const blank = ({ type, visible }: ParsedEffect): Effect => {
  const nowhere = { offset: { x: 0, y: 0 }, radius: 0, spread: 0 }
  return { type, color: { ...TRANSPARENT }, ...nowhere, visible }
}

/** The parsed shapes are copies already, so their colours and offsets can be kept as they are. */
function toSceneEffect(written: ParsedEffect): Effect {
  const { boundVariables: _bindings, ...parsed } = written
  const effect: Effect = { ...blank(written), ...parsed }
  if ('blurType' in parsed) return withSettledBlur(effect)
  // Figma accepts PASS_THROUGH on shadows but stores NORMAL; it is a layer blend mode.
  if (isShadow(effect) && effect.blendMode === 'PASS_THROUGH') effect.blendMode = 'NORMAL'
  if (effect.type === 'NOISE') effect.blendMode ??= 'NORMAL'
  return effect
}

const isShadow = ({ type }: Effect) => type === 'DROP_SHADOW' || type === 'INNER_SHADOW'

/** A blur with only what its kind reads: a start and an end when progressive, neither when even. */
function withSettledBlur(blur: Effect): Effect {
  const { blurType, startRadius, startOffset, endOffset, ...even } = blur
  return blurType === 'PROGRESSIVE' ? { ...even, ...progression(blur) } : even
}

/** A progressive blur's start and end, with Figma's defaults for what is left out. */
function progression({ startRadius = 0, startOffset, endOffset }: Effect) {
  const [top, bottom] = [0, 1].map((y) => ({ x: 0.5, y }))
  return {
    blurType: 'PROGRESSIVE' as const,
    startRadius,
    startOffset: { ...top, ...startOffset },
    endOffset: { ...bottom, ...endOffset }
  }
}

/** The variables an effect's parts are bound to, as Figma's `Effect.boundVariables` names them. */
export type FigmaEffectBindings = NonNullable<v.InferOutput<typeof boundVariables>>

/** The bindings of the layer's effect at `index`, read from the layer's `boundVariables`. */
export function effectBindings(
  bindings: Readonly<Record<string, string>>,
  index: number
): FigmaEffectBindings {
  return eachPart((part) => {
    const id = bindings[effectBindingField(index, part)]
    return id ? { type: 'VARIABLE_ALIAS' as const, id } : undefined
  })
}

/** The variable ids an effect read from a script binds, by part. */
export function effectBindingIds(effect: unknown): Partial<Record<EffectBindingProperty, string>> {
  const { success, output } = v.safeParse(v.object({ boundVariables }), effect)
  const aliases = success ? output.boundVariables : undefined
  return eachPart((part) => aliases?.[part]?.id || undefined)
}

/** What `read` gives for each part of an effect a variable can drive, without the empty ones. */
function eachPart<T>(read: (part: EffectBindingProperty) => T | undefined) {
  const found: Partial<Record<EffectBindingProperty, T>> = {}
  for (const part of EFFECT_BINDING_PROPERTIES) {
    const value = read(part)
    if (value !== undefined) found[part] = value
  }
  return found
}

type EffectReader = (effect: Effect, bindings: FigmaEffectBindings) => FigmaEffect

const readBlur =
  (type: FigmaBlur['type']): EffectReader =>
  (effect, { radius: bound }) => {
    const { visible, radius } = effect
    const blur = { type, visible, radius, boundVariables: bound ? { radius: bound } : {} }
    return effect.blurType === 'PROGRESSIVE'
      ? { ...blur, ...progression(effect) }
      : { ...blur, blurType: 'NORMAL' }
  }

const readShadow = (effect: Effect, boundVariables: FigmaEffectBindings) => ({
  ...pick(effect, ['visible', 'radius']),
  boundVariables,
  color: { ...effect.color },
  offset: { ...effect.offset },
  spread: effect.spread,
  blendMode: effect.blendMode ?? 'NORMAL'
})

/** How Figma's `effects` getter shows each kind, with its defaults for what the file left out. */
const READERS: Record<Effect['type'], EffectReader> = {
  INNER_SHADOW: (effect, bindings) => ({ type: 'INNER_SHADOW', ...readShadow(effect, bindings) }),
  // The renderer draws the shadow behind the node unless this is `false`.
  DROP_SHADOW: (effect, bindings) => ({
    type: 'DROP_SHADOW',
    ...readShadow(effect, bindings),
    showShadowBehindNode: effect.showShadowBehindNode ?? true
  }),
  BACKGROUND_BLUR: readBlur('BACKGROUND_BLUR'),
  LAYER_BLUR: readBlur('LAYER_BLUR'),
  // `.fig` files call a layer blur FOREGROUND_BLUR; the plugin API calls it LAYER_BLUR.
  FOREGROUND_BLUR: readBlur('LAYER_BLUR'),
  TEXTURE: ({ visible, radius, noiseSize = 0.5, clipToShape = true }) => ({
    type: 'TEXTURE',
    visible,
    radius,
    noiseSize,
    clipToShape,
    boundVariables: {}
  }),
  GLASS: ({ visible, radius, ...glass }) => {
    const { lightIntensity = 0.5, lightAngle = -45, refraction = 0.5 } = glass
    const { depth = 20, dispersion = 0 } = glass
    const light = { lightIntensity, lightAngle, refraction, dispersion }
    return { type: 'GLASS', visible, radius, depth, ...light, boundVariables: {} }
  },
  NOISE: ({ visible, blendMode = 'NORMAL', noiseSize = 0.5, density = 0.5, ...grain }) => {
    const { noiseType = 'MONOTONE', color, secondaryColor = WHITE, opacity = 1 } = grain
    const noise = { type: 'NOISE' as const, visible, blendMode, noiseSize, density }
    const shared = { ...noise, color: { ...color }, boundVariables: {} }
    if (noiseType === 'MONOTONE') return { ...shared, noiseType }
    if (noiseType === 'MULTITONE') return { ...shared, noiseType, opacity }
    return { ...shared, noiseType, secondaryColor: { ...secondaryColor } }
  }
}

/** A scene effect in the shape Figma's `effects` getter returns. */
export const toFigmaEffect = (effect: Effect, bindings: FigmaEffectBindings = {}): FigmaEffect =>
  READERS[effect.type](effect, bindings)
