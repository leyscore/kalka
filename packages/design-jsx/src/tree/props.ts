import type { Effect, Fill, SceneNode } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import type { DesignVariable } from '../values/vars'

type NumberProp = number | DesignVariable
type SizeProp = NumberProp | 'fill' | 'hug'
type Place = 'start' | 'center' | 'end'
type Distribution = Place | 'between'
type CrossPlace = Place | 'stretch' | 'baseline'
type Direction = 'auto' | 'ltr' | 'rtl'
type Weight = number | 'normal' | 'medium' | 'bold'

/** A color, a paint made by a helper, or a COLOR variable. */
export type PaintProp = string | Color | Fill | DesignVariable

/** The same optional type for several properties. */
type Each<Names extends string, Value> = { [Name in Names]?: Value }

type LayoutProps = Each<'justify' | 'justifyContent', Distribution> &
  Each<'items' | 'align' | 'alignItems', CrossPlace> &
  Each<'gap' | 'rowGap' | 'columnGap', NumberProp> &
  Each<'p' | 'px' | 'py' | 'pt' | 'pr' | 'pb' | 'pl', NumberProp> & {
    flex?: 'row' | 'col' | 'column'
    /** The way children run; `dir` is the way text reads. */
    flow?: Direction
    dir?: Direction
    wrap?: boolean
    grow?: number
    /** Draws earlier children over later ones: Figma's "first on top". */
    reverseZIndex?: boolean
    /** Makes strokes take space in the layout, like Figma's setting of that name. */
    strokesInLayout?: boolean
    /** Where a grid child sits across its cell… */
    justifySelf?: Place
    /** …and down it. */
    alignSelf?: Place | 'stretch'
  }

type GeometryProps = Each<'w' | 'h', SizeProp> &
  Each<'x' | 'y' | 'minW' | 'maxW' | 'minH' | 'maxH' | 'rotate' | 'rotation', number>

type StrokeWidthPointProp = { position: number } & (
  | { ascent: number; descent: number }
  | { width: number }
)

type StrokeBrushProp = Each<
  'gap' | 'wiggle' | 'sizeJitter' | 'angularJitter' | 'rotation' | 'seed',
  number
> & { type: 'STRETCH' | 'SCATTER'; id: string; reverse?: boolean }

type AppearanceProps = Each<'bg' | 'fill' | 'stroke', PaintProp> &
  Each<'rounded' | 'roundedTL' | 'roundedTR' | 'roundedBL' | 'roundedBR', NumberProp> &
  Each<'strokeWidth' | 'opacity', NumberProp> & {
    fills?: PaintProp[]
    strokeAlign?: 'inside' | 'center' | 'outside'
    strokeDash?: boolean | number[]
    dashPattern?: number[]
    /** The stroke's width along its path in stroke weights, as Figma Draw's profile. */
    strokeWidthProfile?: StrokeWidthPointProp[]
    /** The brush that draws the stroke: one of Kalka's by `id`, with any of its settings. */
    strokeBrush?: StrokeBrushProp | null
    cornerSmoothing?: number
    blendMode?: string
    mask?: boolean | 'alpha' | 'luminance' | 'vector'
    overflow?: 'visible' | 'hidden'
    /** A CSS `box-shadow` list. */
    shadow?: string
    /** The radius of a layer blur. */
    blur?: number
    effects?: Effect[]
  }

type TypeProps = Each<'size' | 'fontSize' | 'lineHeight' | 'letterSpacing', NumberProp> &
  Each<'font' | 'fontFamily' | 'text' | 'characters', string> &
  Each<'weight' | 'fontWeight', Weight> &
  Each<'textAlignHorizontal' | 'textHorizontalAlignment', SceneNode['textAlignHorizontal']> &
  Each<'textAlignVertical' | 'textVerticalAlignment', SceneNode['textAlignVertical']> & {
    color?: PaintProp
    textAlign?: 'left' | 'center' | 'right' | 'justified'
    textAutoResize?: 'none' | 'width' | 'height'
  }

/** How a layer looks and lays out its children. */
export type StyleProps = LayoutProps & GeometryProps & AppearanceProps & TypeProps

type ElementProps<Properties> = StyleProps & {
  name?: string
  key?: string | number
  children?: unknown
  /** Variables by the scene field they drive, for fields without a property of their own. */
  bind?: Record<string, unknown>
  /** Component properties that drive this layer. */
  propertyRefs?: SceneNode['componentPropertyReferences']
  properties?: Properties
  [prop: string]: unknown
}

export type BaseProps = ElementProps<never>
export type TextProps = BaseProps
export type ComponentProps = ElementProps<SceneNode['componentPropertyDefinitions']>
export type InstanceProps = ElementProps<SceneNode['componentPropertyAssignments']> &
  Each<'of' | 'component' | 'componentId', string>
