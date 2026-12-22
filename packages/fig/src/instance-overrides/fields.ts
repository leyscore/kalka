import { mapValues } from 'es-toolkit/object'

import { UNSET_GUID } from '@kalka/kiwi/fig/guid'
import type { SceneNode } from '@kalka/scene-graph'

/** What Figma writes in place of a style that an instance took off. */
export const CLEARED_STYLE = { guid: { ...UNSET_GUID } }

/**
 * The fields of Figma's records that an instance can claim, by the way their values are written
 * back, each with the layer fields it sets. One with several sets them all.
 */
const FIELDS_BY_KIND = {
  scalar: { name: 'name', opacity: 'opacity', fontSize: 'fontSize' },
  visible: { visible: 'visible' },
  // The styles of ranges go with the characters (Figma desktop 126).
  text: { textData: ['text', 'styleRuns'] },
  'text-style': { styleIdForText: 'textStyleId' },
  paint: { fillPaints: 'fills', strokePaints: 'strokes' },
  size: { size: ['width', 'height'] },
  'layout-distance': {
    stackSpacing: 'itemSpacing',
    stackCounterSpacing: 'counterAxisSpacing',
    stackHorizontalPadding: 'paddingLeft',
    stackVerticalPadding: 'paddingTop',
    stackPaddingRight: 'paddingRight',
    stackPaddingBottom: 'paddingBottom'
  },
  'layout-mode': {
    textAutoResize: 'textAutoResize',
    stackChildPrimaryGrow: 'layoutGrow',
    stackPrimarySizing: 'primaryAxisSizing',
    stackCounterSizing: 'counterAxisSizing',
    stackChildAlignSelf: 'layoutAlignSelf'
  },
  // Written as the layer's own record has them (Figma desktop 126).
  node: {
    cornerRadius: 'cornerRadius',
    rectangleTopLeftCornerRadius: 'topLeftRadius',
    rectangleTopRightCornerRadius: 'topRightRadius',
    rectangleBottomRightCornerRadius: 'bottomRightRadius',
    rectangleBottomLeftCornerRadius: 'bottomLeftRadius',
    rectangleCornerRadiiIndependent: 'independentCorners',
    cornerSmoothing: 'cornerSmoothing',
    strokeWeight: 'strokeWeight',
    strokeAlign: 'strokeAlign',
    borderTopWeight: 'borderTopWeight',
    borderRightWeight: 'borderRightWeight',
    borderBottomWeight: 'borderBottomWeight',
    borderLeftWeight: 'borderLeftWeight',
    borderStrokeWeightsIndependent: 'independentStrokeWeights',
    strokeCap: 'strokeCap',
    strokeJoin: 'strokeJoin',
    miterLimit: 'strokeMiterLimit',
    dashPattern: 'dashPattern',
    blendMode: 'blendMode',
    effects: 'effects',
    locked: 'locked',
    frameMaskDisabled: 'clipsContent',
    layoutGrids: 'layoutGrids',
    styleIdForFill: 'fillStyleId',
    styleIdForStrokeFill: 'strokeStyleId',
    styleIdForEffect: 'effectStyleId',
    stackPrimaryAlignItems: 'primaryAxisAlign',
    stackCounterAlignItems: 'counterAxisAlign',
    stackPositioning: 'layoutPositioning',
    fontName: ['fontFamily', 'fontWeight', 'italic'],
    fontVariations: 'fontVariations',
    lineHeight: 'lineHeight',
    letterSpacing: 'letterSpacing',
    textCase: 'textCase',
    textDecoration: 'textDecoration',
    textAlignHorizontal: 'textAlignHorizontal',
    textAlignVertical: 'textAlignVertical',
    textTruncation: 'textTruncation',
    maxLines: 'maxLines'
  }
} as const satisfies Record<string, Record<string, keyof SceneNode | readonly (keyof SceneNode)[]>>

type Kinds = typeof FIELDS_BY_KIND
type Kind = keyof Kinds

export type RawOverrideField = { [K in Kind]: keyof Kinds[K] }[Kind]

export interface OverrideField {
  readonly kind: Kind
  readonly scene: readonly (keyof SceneNode)[]
  /**
   * What Figma takes a record without the field for. A claim of just that has to be written out,
   * or the component's value stays.
   */
  readonly absent?: unknown
}

const ABSENT: Partial<Record<RawOverrideField, unknown>> = {
  cornerRadius: 0,
  rectangleTopLeftCornerRadius: 0,
  rectangleTopRightCornerRadius: 0,
  rectangleBottomRightCornerRadius: 0,
  rectangleBottomLeftCornerRadius: 0,
  rectangleCornerRadiiIndependent: false,
  cornerSmoothing: 0,
  strokeAlign: 'CENTER',
  borderStrokeWeightsIndependent: false,
  strokeCap: 'NONE',
  strokeJoin: 'MITER',
  dashPattern: [],
  blendMode: 'PASS_THROUGH',
  effects: [],
  locked: false,
  layoutGrids: [],
  // Figma desktop 126 writes this for a style an instance took off its component's.
  styleIdForFill: CLEARED_STYLE,
  styleIdForStrokeFill: CLEARED_STYLE,
  styleIdForEffect: CLEARED_STYLE,
  fontVariations: [],
  lineHeight: { value: 100, units: 'PERCENT' },
  textCase: 'ORIGINAL',
  textDecoration: 'NONE',
  textTruncation: 'DISABLED'
}

export const OVERRIDE_FIELDS = Object.assign(
  {},
  ...Object.entries(FIELDS_BY_KIND).map(([kind, fields]) =>
    mapValues(
      fields as Record<string, keyof SceneNode | readonly (keyof SceneNode)[]>,
      (scene, raw) => ({
        kind: kind as Kind,
        scene: [scene].flat(),
        absent: ABSENT[raw as RawOverrideField]
      })
    )
  )
) as Readonly<Record<RawOverrideField, OverrideField>>

type RawClaim = { raw: RawOverrideField; field: OverrideField }

function claimsBySceneField(): ReadonlyMap<keyof SceneNode, readonly RawClaim[]> {
  const claims = new Map<keyof SceneNode, RawClaim[]>()
  for (const [raw, field] of Object.entries(OVERRIDE_FIELDS) as [RawOverrideField, OverrideField][])
    for (const scene of field.scene)
      claims.set(scene, [...(claims.get(scene) ?? []), { raw, field }])
  return claims
}

/** The layer fields an instance can change, with the fields of a record that say so. */
export const SCENE_OVERRIDE_FIELDS = claimsBySceneField()

/** The gaps and paddings of auto layout. */
export const LAYOUT_DISTANCE_FIELDS = Object.keys(
  FIELDS_BY_KIND['layout-distance']
) as (keyof Kinds['layout-distance'])[]

/**
 * What an instance does not take from its component. An instance's record says so itself, or else
 * the default holds: in saved files, a nested instance without a grow, of a component that
 * grows, did not grow when it was resized.
 *
 * First comes what makes a component one. Of 26,211 instance records in `gold-preview`,
 * `material3`, `slots` and `variable-override-precedence`, none has any of it but an override
 * key and a symbol version of its own. Then comes how a layer sits in what holds it.
 */
export const UNINHERITED_COMPONENT_FIELDS = [
  'componentPropDefs',
  'variantPropSpecs',
  'overrideKey',
  'componentKey',
  'publishID',
  'publishedVersion',
  'isSymbolPublishable',
  'sharedSymbolVersion',
  'sourceLibraryKey',

  'stackPositioning',
  'stackChildPrimaryGrow',
  'stackChildAlignSelf',
  'horizontalConstraint',
  'verticalConstraint'
] as const
