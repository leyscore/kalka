import {
  createComponentPropertyId,
  type SceneGraph,
  type SceneNode,
  type Stroke
} from '@kalka/scene-graph'
import { getAxisAlignedBoundsInParent } from '@kalka/scene-graph/coordinate'
import { deriveVariantProperties } from '@kalka/scene-graph/variant-properties'

/** Space around the variants of a set made on the canvas. */
export const VARIANT_SET_PADDING = 20

/** The dashed purple line Figma draws around a set. */
const outline = (): Stroke => ({
  type: 'SOLID',
  color: { r: 0x8a / 0xff, g: 0x38 / 0xff, b: 0xf5 / 0xff, a: 1 },
  opacity: 1,
  visible: true,
  align: 'INSIDE',
  weight: 1,
  dashPattern: [10, 5]
})

/** How a new set looks, by what makes it in Figma. */
const LOOKS = {
  /** The Combine as variants command: room around the variants, and an outline. */
  canvas: () => ({ padding: VARIANT_SET_PADDING, strokes: [outline()], cornerRadius: 5 }),
  /** The plugin API: a bare set that fits its variants exactly. */
  script: () => ({ padding: 0, strokes: [], cornerRadius: 0 })
}

export type VariantSetStyle = keyof typeof LOOKS

/** The set's name: what comes before the first slash of its first variant's name. */
const setName = (variants: readonly SceneNode[]): string =>
  variants.at(0)?.name.split('/', 1)[0].trim() || 'Component Set'

/** Name, place and look of a set made around `components` in `parentId`, as Figma makes it. */
export function variantSetProps(
  graph: SceneGraph,
  components: readonly SceneNode[],
  parentId: string,
  style: VariantSetStyle
): Partial<SceneNode> {
  const { padding, ...look } = LOOKS[style]()
  const { x, y, width, height } = getAxisAlignedBoundsInParent(components, parentId, graph)
  return {
    ...look,
    name: setName(components),
    fills: [],
    x: x - padding,
    y: y - padding,
    width: width + 2 * padding,
    height: height + 2 * padding
  }
}

/**
 * Gives a set the variant properties its variants' names spell, as Figma does: slash paths such
 * as `Button/Primary`, else `Property=Value` pairs such as `State=On, Size=Large`.
 */
export function applyVariantProperties(
  graph: SceneGraph,
  components: readonly SceneNode[],
  setId: string
): void {
  const properties = deriveVariantProperties([...components], createComponentPropertyId)
  if (!properties) return
  const { definitions, variants } = properties
  for (const [variantId, fields] of variants) graph.updateNode(variantId, fields)
  graph.updateNode(setId, { componentPropertyDefinitions: definitions })
}
