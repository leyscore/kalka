import type { Effect } from '@kalka/scene-graph'

import type { useEffectMessages, useI18n } from '#vue/i18n/useI18n.js'

type EffectType = Effect['type']

const isAny =
  (...types: EffectType[]) =>
  (type: string) =>
    types.some((known) => known === type)

export const isShadow = isAny('DROP_SHADOW', 'INNER_SHADOW')
export const isBlur = isAny('LAYER_BLUR', 'BACKGROUND_BLUR', 'FOREGROUND_BLUR')

/** The effect kinds a menu offers, in its order. */
export function effectChoices(
  panels: ReturnType<typeof useI18n>['panels']['value'],
  effects: ReturnType<typeof useEffectMessages>['value']
): { value: EffectType; label: string }[] {
  return [
    { value: 'DROP_SHADOW', label: panels.dropShadow },
    { value: 'INNER_SHADOW', label: panels.innerShadow },
    { value: 'LAYER_BLUR', label: panels.layerBlur },
    { value: 'BACKGROUND_BLUR', label: panels.backgroundBlur },
    { value: 'FOREGROUND_BLUR', label: panels.foregroundBlur },
    { value: 'NOISE', label: effects.noise },
    { value: 'TEXTURE', label: effects.texture },
    { value: 'GLASS', label: effects.glass }
  ]
}

export function createDefaultEffect(): Effect {
  return {
    type: 'DROP_SHADOW',
    color: { r: 0, g: 0, b: 0, a: 0.25 },
    offset: { x: 0, y: 4 },
    radius: 4,
    spread: 0,
    visible: true
  }
}

/** The fields only some kinds of effect have, cleared when an effect changes kind. */
const KIND_FIELDS = {
  blurType: undefined,
  startRadius: undefined,
  startOffset: undefined,
  endOffset: undefined,
  noiseType: undefined,
  noiseSize: undefined,
  density: undefined,
  secondaryColor: undefined,
  opacity: undefined,
  clipToShape: undefined,
  refraction: undefined,
  depth: undefined,
  lightAngle: undefined,
  lightIntensity: undefined,
  dispersion: undefined
} satisfies Partial<Record<keyof Effect, undefined>>

/** What Figma starts these kinds with. The others only keep their radius. */
const STARTING_FIELDS: Partial<Record<EffectType, Partial<Effect>>> = {
  NOISE: {
    color: { r: 0, g: 0, b: 0, a: 0.25 },
    noiseType: 'MONOTONE',
    noiseSize: 0.5,
    density: 0.5
  },
  TEXTURE: { radius: 4, noiseSize: 0.5, clipToShape: true },
  GLASS: {
    radius: 4,
    refraction: 0.8,
    depth: 20,
    lightAngle: -45,
    lightIntensity: 0.8,
    dispersion: 0.5
  }
}

/**
 * The settings an effect takes when it becomes `type`, as Figma starts them: a shadow's offset,
 * a noise's grain, a texture's spread, a glass's light and refraction. A blur keeps its radius.
 */
export function effectKindDefaults(type: EffectType, from: Effect): Partial<Effect> {
  const changes = { ...KIND_FIELDS, type }
  if (isShadow(type) && isShadow(from.type)) return changes
  const offset = { x: 0, y: isShadow(type) ? 4 : 0 }
  return { ...changes, offset, spread: 0, ...structuredClone(STARTING_FIELDS[type]) }
}
