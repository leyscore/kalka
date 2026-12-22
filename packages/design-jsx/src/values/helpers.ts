import { difference } from 'es-toolkit/array'
import { mapValues } from 'es-toolkit/object'
import { isPlainObject } from 'es-toolkit/predicate'

import * as effects from './effects'
import * as paints from './paints'

/**
 * The option names of a helper, listed in the order warnings give them. A name the options type
 * does not have, or one missing here, is a type error.
 */
function optionNames<Options>() {
  return <const Names extends readonly (keyof Options & string)[]>(
    ...names: [keyof Options] extends [Names[number]] ? Names : never
  ): readonly string[] => names
}

const SHADOW = optionNames<effects.ShadowEffectOptions>()(
  'color',
  'x',
  'y',
  'offset',
  'radius',
  'spread',
  'visible',
  'blendMode',
  'showShadowBehindNode'
)
const BLUR = optionNames<effects.BlurEffectOptions>()(
  'radius',
  'visible',
  'blurType',
  'startRadius',
  'startOffset',
  'endOffset'
)
const NOISE = optionNames<effects.NoiseEffectOptions>()(
  'noiseType',
  'color',
  'secondaryColor',
  'opacity',
  'noiseSize',
  'density',
  'blendMode',
  'visible'
)
const TEXTURE = optionNames<effects.TextureEffectOptions>()(
  'noiseSize',
  'radius',
  'clipToShape',
  'visible'
)
const GLASS = optionNames<effects.GlassEffectOptions>()(
  'radius',
  'refraction',
  'depth',
  'lightAngle',
  'lightIntensity',
  'dispersion',
  'visible'
)
const SOLID = optionNames<paints.SolidPaintOptions>()('opacity', 'visible', 'blendMode')
const GRADIENT = optionNames<paints.GradientPaintOptions>()(
  'opacity',
  'visible',
  'blendMode',
  'transform'
)

type Helper = (...args: never[]) => unknown

/** Helpers that take the same options. */
interface HelperGroup {
  /** Which argument the options are. */
  at: number
  /** The options these helpers read. */
  takes: readonly string[]
  helpers: Record<string, Helper>
}

const HELPER_GROUPS: readonly HelperGroup[] = [
  {
    at: 0,
    takes: SHADOW,
    helpers: { dropShadow: effects.dropShadow, innerShadow: effects.innerShadow }
  },
  {
    at: 0,
    takes: BLUR,
    helpers: {
      layerBlur: effects.layerBlur,
      backgroundBlur: effects.backgroundBlur,
      foregroundBlur: effects.foregroundBlur
    }
  },
  { at: 0, takes: NOISE, helpers: { noise: effects.noise } },
  { at: 0, takes: TEXTURE, helpers: { texture: effects.texture } },
  { at: 0, takes: GLASS, helpers: { glass: effects.glass } },
  { at: 1, takes: SOLID, helpers: { solid: paints.solid } },
  { at: 2, takes: GRADIENT, helpers: { gradient: paints.gradient } },
  {
    at: 1,
    takes: GRADIENT,
    helpers: {
      linearGradient: paints.linearGradient,
      radialGradient: paints.radialGradient,
      angularGradient: paints.angularGradient,
      diamondGradient: paints.diamondGradient
    }
  }
]

function ignoredOption(helper: string, option: string, takes: readonly string[]): string {
  // CSS and Tailwind call it a blur; Figma's effects, and these helpers, a radius.
  const advice =
    option === 'blur' && takes.includes('radius')
      ? 'Use "radius", the name Figma uses.'
      : `Supported options: ${takes.join(', ')}.`
  return `Unsupported option "${option}" in ${helper}() is ignored. ${advice}`
}

/**
 * The paint and effect helpers for a design JSX string to call. An option a helper does not
 * read, which is what a misspelled one looks like, adds a warning to `warnings`.
 */
export function designJSXHelpers(warnings: string[]): Record<string, Helper> {
  const watched = HELPER_GROUPS.map(({ at, takes, helpers }) =>
    mapValues(helpers, (helper, name) => (...args: never[]) => {
      const options: unknown = args[at]
      if (isPlainObject(options)) {
        const ignored = difference(Object.keys(options), takes)
        warnings.push(...ignored.map((option) => ignoredOption(name, option, takes)))
      }
      return helper(...args)
    })
  )
  return Object.assign({}, ...watched) as Record<string, Helper>
}
