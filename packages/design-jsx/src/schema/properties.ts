import { mapValues } from 'es-toolkit/object'

const words = (list: string): string[] => list.split(' ')

/**
 * Every property name design JSX accepts, by what it sets. The order is the one the authoring
 * reference and the code editor list them in.
 */
const PROPERTY_FAMILIES = {
  identity: 'name key',
  flow: 'flex flow dir gap wrap rowGap columnGap justify justifyContent items align alignItems grow',
  size: 'w h width height minW maxW minH maxH',
  position: 'x y top left position constraints',
  padding: 'p padding px py pt pr pb pl',
  fill: 'bg fill fills background backgroundColor',
  stroke: 'stroke border borderColor strokeWidth borderWidth strokeAlign strokeDash strokeCap',
  strokeDetail: 'strokeJoin dashPattern strokes strokeWeights strokeWidthProfile strokeBrush',
  corners: 'rounded borderRadius roundedTL roundedTR roundedBL roundedBR cornerRadius',
  appearance: 'cornerSmoothing opacity blendMode rotate rotation overflow mask visible locked',
  effects: 'shadow blur effects',
  font: 'size fontSize font fontFamily weight fontWeight italic color',
  content: 'text characters content value title',
  textAlignment: 'textAlign textAlignHorizontal textHorizontalAlignment textAlignVertical',
  textBox: 'textVerticalAlignment textAutoResize lineHeight letterSpacing textDecoration textCase',
  textClamp: 'maxLines truncate',
  grid: 'grid columns rows colStart rowStart col row colSpan rowSpan justifySelf alignSelf',
  layoutFlags: 'reverseZIndex strokesInLayout',
  shape: 'points pointCount innerRadius',
  authoring: 'label style bind',
  components: 'component componentId properties propertyRefs of',
  // Prototype interactions, naming the layers they go to.
  prototype: 'interactions',
  // What a Reka UI root behaves as, by Reka's own property names.
  behaviour: 'modelValue open disabled filled states min max step defaultValue'
}

export const DESIGN_JSX_SUPPORTED_PROPERTY_NAMES: readonly string[] =
  Object.values(PROPERTY_FAMILIES).flatMap(words)

export const DESIGN_JSX_SUPPORTED_PROPERTIES: ReadonlySet<string> = new Set(
  DESIGN_JSX_SUPPORTED_PROPERTY_NAMES
)

/**
 * The other names of a property, keyed by the one design JSX writes. The first name that is set
 * gives the value, the written name before these; editors look a value up under all of them.
 */
export const DESIGN_JSX_PROPERTY_ALIASES: Readonly<Record<string, readonly string[]>> = mapValues(
  {
    w: 'width',
    h: 'height',
    bg: 'fill background backgroundColor',
    stroke: 'border borderColor',
    rounded: 'cornerRadius borderRadius',
    rotate: 'rotation',
    p: 'padding',
    colStart: 'col',
    rowStart: 'row',
    justify: 'justifyContent',
    items: 'align alignItems',
    size: 'fontSize',
    font: 'fontFamily',
    weight: 'fontWeight',
    textAlign: 'textAlignHorizontal textHorizontalAlignment',
    textAlignVertical: 'textVerticalAlignment'
  },
  words
)

/** A key of the `style` prop; one with `px` also takes a length such as `'320px'`. */
export interface DesignJSXStyleKey {
  key: string
  px?: boolean
}

const css = (...keys: string[]): DesignJSXStyleKey[] => keys.map((key) => ({ key }))
const length = (key: string): DesignJSXStyleKey[] => [{ key, px: true }]

/**
 * The `style={{ … }}` keys that stand in for a property written under none of its names, in the
 * order they are tried.
 */
export const DESIGN_JSX_STYLE_KEYS: Readonly<Record<string, readonly DesignJSXStyleKey[]>> = {
  bg: css('background', 'backgroundColor'),
  color: css('color'),
  stroke: css('borderColor'),
  strokeWidth: length('borderWidth'),
  rounded: length('borderRadius'),
  size: length('fontSize'),
  weight: css('fontWeight'),
  w: length('width'),
  h: length('height'),
  opacity: css('opacity')
}

const spellings = new Map(
  Object.entries(DESIGN_JSX_PROPERTY_ALIASES).map(([name, others]) => [name, [name, ...others]])
)

/** All the names of a property, starting with the one design JSX writes. */
export function designJSXPropertyNames(name: string): readonly string[] {
  return spellings.get(name) ?? [name]
}

/** What `props` gives a property, from the first of its names holding a value. */
export function designJSXProp(props: Readonly<Record<string, unknown>>, name: string): unknown {
  const written = props[name]
  if (written != null) return written
  const other = DESIGN_JSX_PROPERTY_ALIASES[name]?.find((alias) => props[alias] != null)
  return other === undefined ? undefined : props[other]
}
