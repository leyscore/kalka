import { DESIGN_JSX_SUPPORTED_PROPERTY_NAMES } from './properties'

export * from './elements'
export * from './properties'

/** Names as completion offers them, each with the sentence shown beside it. */
const defined = (names: readonly string[], kind: string) =>
  names.map((name) => ({ name, description: `Kalka ${name} ${kind}.` }))

export const DESIGN_JSX_PROPERTIES = defined(DESIGN_JSX_SUPPORTED_PROPERTY_NAMES, 'property')

const PAINT_HELPERS = 'solid gradient linearGradient radialGradient angularGradient diamondGradient'
const EFFECT_HELPERS =
  'dropShadow innerShadow layerBlur backgroundBlur foregroundBlur noise texture glass'

/** The functions a design JSX string can call. */
export const DESIGN_JSX_HELPERS = defined(
  `${PAINT_HELPERS} ${EFFECT_HELPERS} designVar defineVars`.split(' '),
  'helper'
)
