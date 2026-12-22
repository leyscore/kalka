import { invert } from 'es-toolkit/object'

import type { Effect as KiwiEffect } from '@kalka/kiwi/fig/codec'
import type { BlendMode, Effect, NoiseType } from '@kalka/scene-graph'

import { safeColor, sceneColor } from './color'

/** The effects records name otherwise than layers do. */
const RENAMED = { TEXTURE: 'GRAIN' } as const
const READ_NAMES: Partial<Record<string, Effect['type']>> = invert(RENAMED)

/** The other effects a layer draws; a record's repeats, symmetries and custom effects stay raw. */
const SAME_NAMED: ReadonlySet<string> = new Set<Effect['type']>([
  'DROP_SHADOW',
  'INNER_SHADOW',
  'LAYER_BLUR',
  'FOREGROUND_BLUR',
  'BACKGROUND_BLUR',
  'NOISE',
  'GLASS'
])

const NOISE_TYPES: ReadonlySet<string> = new Set<NoiseType>(['MONOTONE', 'DUOTONE', 'MULTITONE'])

/** A glass's settings, by the plugin API's name and then the one in records. */
const GLASS_SETTINGS = [
  ['refraction', 'refractionIntensity'],
  ['depth', 'refractionRadius'],
  ['lightAngle', 'specularAngle'],
  ['lightIntensity', 'specularIntensity'],
  ['dispersion', 'chromaticAberration'],
  ['bevelSize', 'bevelSize'],
  ['reflectionDistance', 'reflectionDistance']
] as const satisfies [keyof Effect, keyof KiwiEffect][]

/** A new progressive blur of Figma's goes from the middle of the top edge to that of the bottom. */
const BLUR_START = { x: 0.5, y: 0 }
const BLUR_END = { x: 0.5, y: 1 }

/** A record's effect type as a layer has it, or undefined for one Kalka does not draw. */
function readType(type: string): Effect['type'] | undefined {
  return READ_NAMES[type] ?? (SAME_NAMED.has(type) ? (type as Effect['type']) : undefined)
}

/** The type records give an effect; a blur of the layer is always the newer foreground blur. */
export function kiwiEffectType(type: Effect['type']): KiwiEffect['type'] {
  if (type === 'TEXTURE') return RENAMED[type]
  return type === 'LAYER_BLUR' ? 'FOREGROUND_BLUR' : type
}

function readBlur(saved: KiwiEffect, effect: Effect): void {
  if (saved.blurOpType !== 'PROGRESSIVE') return
  const { startRadius = 0, startOffset, endOffset } = saved
  Object.assign(effect, { blurType: 'PROGRESSIVE', startRadius })
  if (startOffset) effect.startOffset = { x: startOffset.x, y: startOffset.y }
  if (endOffset) effect.endOffset = { x: endOffset.x, y: endOffset.y }
}

function readNoise(saved: KiwiEffect, effect: Effect): void {
  const { noiseType = '', density, opacity, secondaryColor } = saved
  effect.noiseType = NOISE_TYPES.has(noiseType) ? (noiseType as NoiseType) : 'MONOTONE'
  if (density !== undefined) effect.density = density
  if (opacity !== undefined) effect.opacity = opacity
  if (secondaryColor) effect.secondaryColor = sceneColor(secondaryColor)
}

/** Reads what only an effect's kind has. */
function readKind(saved: KiwiEffect, effect: Effect): void {
  const { type } = effect
  if (type.endsWith('_BLUR')) readBlur(saved, effect)
  if (type === 'NOISE') readNoise(saved, effect)
  if (type === 'TEXTURE') effect.clipToShape = saved.clipToShape ?? true
  if ((type === 'NOISE' || type === 'TEXTURE') && saved.noiseSize)
    effect.noiseSize = saved.noiseSize.x
  if (type !== 'GLASS') return
  for (const [setting, name] of GLASS_SETTINGS)
    if (saved[name] !== undefined) effect[setting] = saved[name]
}

export function convertEffects(effects: KiwiEffect[] = []): Effect[] {
  return effects.flatMap((saved) => {
    const type = readType(saved.type)
    if (!type) return []
    const { offset = { x: 0, y: 0 }, radius = 0, spread = 0 } = saved
    const { visible = true, showShadowBehindNode = true } = saved
    const blendMode = (saved.blendMode ?? 'NORMAL') as BlendMode
    const effect: Effect = {
      type,
      color: sceneColor(saved.color),
      offset,
      radius,
      spread,
      visible,
      blendMode,
      showShadowBehindNode
    }
    readKind(saved, effect)
    return [effect]
  })
}

/** What only an effect's kind has, as records hold it. */
export function kiwiEffectKindFields(effect: Effect): Partial<KiwiEffect> {
  const { type, noiseSize, density, opacity, secondaryColor } = effect
  const fields: Partial<KiwiEffect> = {}
  if (effect.blurType === 'PROGRESSIVE') {
    const { startRadius = 0, startOffset = BLUR_START, endOffset = BLUR_END } = effect
    Object.assign(fields, { blurOpType: 'PROGRESSIVE', startRadius, startOffset, endOffset })
  }
  if (noiseSize !== undefined) fields.noiseSize = { x: noiseSize, y: noiseSize }
  if (type === 'NOISE') {
    fields.noiseType = effect.noiseType ?? 'MONOTONE'
    if (density !== undefined) fields.density = density
    if (opacity !== undefined) fields.opacity = opacity
    if (secondaryColor) fields.secondaryColor = safeColor(secondaryColor)
  }
  if (type === 'TEXTURE') fields.clipToShape = effect.clipToShape ?? true
  if (type === 'GLASS')
    for (const [setting, name] of GLASS_SETTINGS)
      if (effect[setting] !== undefined) fields[name] = effect[setting]
  return fields
}
