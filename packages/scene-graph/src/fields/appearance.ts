import type { SceneNode } from '../types'
import { BORDER_WEIGHTS, CORNER_RADII } from './families'

type Fields = readonly (keyof SceneNode)[]

/** What a layer is painted with, and how it blends. */
export const PAINT_FIELDS = [
  'opacity',
  'blendMode',
  'effects',
  'fills',
  'strokes'
] as const satisfies Fields

/** How strokes are drawn, beside their paints. */
export const STROKE_FIELDS = [
  ...(['Weight', 'Align', 'Cap', 'Join', 'MiterLimit', 'WidthProfile', 'Brush'] as const).map(
    (part) => `stroke${part}` as const
  ),
  'dashPattern',
  'independentStrokeWeights',
  ...BORDER_WEIGHTS
] as const satisfies Fields

export const CORNER_FIELDS = [
  'cornerRadius',
  'independentCorners',
  ...CORNER_RADII,
  'cornerSmoothing'
] as const satisfies Fields
