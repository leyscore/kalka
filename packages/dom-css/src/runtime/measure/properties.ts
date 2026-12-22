import type { CSSComputeOptions, DesignStyleDeclaration } from '#dom-css/types'

const SIDES = ['top', 'right', 'bottom', 'left'] as const
const perSide = <T extends string>(name: (side: (typeof SIDES)[number]) => T) => SIDES.map(name)

/** The computed properties a layer has a field for, by what they decide about it. */
const LAYER_PROPERTIES = [
  // Whether and where it is
  ['display', 'visibility', 'position', 'z-index', ...SIDES],
  ['transform', 'rotate', 'align-self', ...perSide((side) => `margin-${side}`)],
  // Its size
  ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'aspect-ratio'],
  ['overflow', 'object-fit'],
  // How it lays out what is in it
  ['flex-direction', 'flex-wrap', 'justify-content', 'align-items'],
  ['gap', 'row-gap', 'column-gap', ...perSide((side) => `padding-${side}`)],
  // How it is painted
  ['background-color', 'background-image', 'background-clip', 'opacity'],
  ['box-shadow', 'filter', 'backdrop-filter', 'border-radius'],
  perSide((side) => `border-${side}-width`),
  perSide((side) => `border-${side}-style`),
  perSide((side) => `border-${side}-color`),
  ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((at) => `border-${at}-radius`),
  // Its text
  ['color', 'font-family', 'font-size', 'font-style', 'font-weight'],
  ['line-height', 'letter-spacing', 'text-align', 'white-space'],
  ['text-decoration-line', 'text-shadow', 'text-transform']
].flat()

/** What the browser computed for those, or for everything it knows when the options ask for it. */
export function readComputedStyle(
  computed: CSSStyleDeclaration,
  { includeBrowserDefaults }: CSSComputeOptions
): DesignStyleDeclaration {
  const properties = includeBrowserDefaults ? Array.from(computed) : LAYER_PROPERTIES
  const style: DesignStyleDeclaration = {}
  for (const property of properties) {
    const value = computed.getPropertyValue(property)
    if (value !== '') style[property] = value
  }
  return style
}
