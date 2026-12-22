import {
  newStrokeGeometry,
  sharedStyleRefKey,
  type Fill,
  type SharedStyleKind,
  type Stroke
} from '@kalka/scene-graph'
import {
  getFillOkHCL,
  getStrokeOkHCL,
  normalizeColor,
  setNodeFillOkHCL,
  setNodeStrokeOkHCL,
  type OkHCLColor,
  type OkHCLPayload
} from '@kalka/scene-graph/color'
import { copyFills, copyStrokes } from '@kalka/scene-graph/copy'
import { layerCSS } from '@kalka/scene-graph/css-model'

import {
  effectBindings,
  parseFigmaEffects,
  toFigmaEffect,
  type FigmaEffect
} from '#core/figma-api/effects'
import type { LayerHandle } from '#core/figma-api/layer'
import { getPageBackgrounds, setPageBackgrounds } from '#core/figma-api/page-backgrounds'
import {
  followed,
  overriding,
  stored,
  type MethodTable,
  type PropertyTable,
  type Writable
} from '#core/figma-api/property'
import { styleLinkChanges } from '#core/figma-api/styles'

import {
  applyEffectBindings,
  applyPaintBindings,
  paintsWithBindings,
  withoutPaintBindings
} from './variables'

/** What Figma returns where the parts of a layer do not agree. */
export const MIXED = Symbol('mixed')

/** Paints as scripts write them, complete and without the bindings, which the layer keeps. */
function givenPaints<Paint extends Fill | Stroke>(paints: readonly Paint[]): Paint[] {
  return withoutPaintBindings(paints).map((paint) => {
    const { opacity = 1, visible = true } = paint as Partial<Paint>
    return { ...paint, opacity, visible, color: normalizeColor(paint.color) }
  })
}

const fills: Writable<readonly Fill[]> = {
  get: ({ node }) =>
    Object.freeze(paintsWithBindings(copyFills(node.fills), node.boundVariables, 'fills')),
  set(layer, paints) {
    const complete = givenPaints(paints).map((fill) => ({
      ...fill,
      gradientStops: fill.gradientStops?.map((stop) => ({
        ...stop,
        color: normalizeColor(stop.color)
      }))
    }))
    layer.change({ fills: complete })
    applyPaintBindings(layer, 'fills', paints)
  }
}

const strokes: Writable<readonly Stroke[]> = {
  get: ({ node }) =>
    Object.freeze(paintsWithBindings(copyStrokes(node.strokes), node.boundVariables, 'strokes')),
  // Figma paints carry no geometry; a stroke takes the layer's weight and alignment, which outlast
  // its strokes.
  set(layer, paints: ReadonlyArray<Omit<Stroke, 'align' | 'weight'> & Partial<Stroke>>) {
    const { weight, align } = newStrokeGeometry(layer.node)
    // The script keeps its paint objects; the layer gets its own copies of every nested value.
    const own = copyStrokes(
      givenPaints(paints as readonly Stroke[]).map((paint) => {
        const given: Partial<Stroke> = paint
        return { ...paint, weight: given.weight ?? weight, align: given.align ?? align }
      })
    )
    const kept = newStrokeGeometry({ strokes: own, strokeWeight: weight, strokeAlign: align })
    layer.change({ strokes: own, strokeWeight: kept.weight, strokeAlign: kept.align })
    applyPaintBindings(layer, 'strokes', paints)
  }
}

const effects: Writable<readonly FigmaEffect[]> = {
  get: ({ node: { effects: drawn, boundVariables } }) =>
    Object.freeze(
      drawn.map((effect, at) => toFigmaEffect(effect, effectBindings(boundVariables, at)))
    ),
  set(layer, value) {
    layer.change({ effects: parseFigmaEffects(value) })
    applyEffectBindings(layer, value)
  }
}

/**
 * Links a layer to a shared style; one in the document gives the layer its values, as in Figma.
 * A link made inside an instance is an override.
 */
function linkStyle(layer: LayerHandle, kind: SharedStyleKind, styleId: string): void {
  layer.change(styleLinkChanges(layer.scene, layer.node, kind, styleId))
}

/** The ID of the shared style a layer follows, empty without one. */
function styleLink(kind: SharedStyleKind): Writable<string> {
  const field = sharedStyleRefKey(kind)
  return {
    get: ({ node }) => node[field] ?? '',
    set: (layer, styleId) => linkStyle(layer, kind, styleId)
  }
}

/** The setter dynamic-page plugins must use, such as Figma's `setFillStyleIdAsync`. */
const styleLinkSetter = (kind: SharedStyleKind) => async (layer: LayerHandle, styleId: string) =>
  linkStyle(layer, kind, styleId)

const CORNERS = (['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const).map(
  (corner) => `${corner}Radius` as const
)

const corner = (field: (typeof CORNERS)[number]): Writable<number> => ({
  get: ({ node }) => node[field],
  set: (layer, radius) => layer.change({ [field]: radius, independentCorners: true })
})

export const lookProperties = {
  fills,
  strokes,
  effects,
  backgrounds: {
    get: ({ node }): readonly Fill[] => getPageBackgrounds(node),
    set: ({ scene, node }, paints: readonly Fill[]) => setPageBackgrounds(scene, node, paints)
  },

  fillStyleId: styleLink('fill'),
  strokeStyleId: styleLink('stroke'),
  effectStyleId: styleLink('effect'),
  gridStyleId: styleLink('grid'),
  textStyleId: styleLink('text'),

  visible: stored('visible'),
  opacity: stored('opacity'),
  blendMode: stored('blendMode'),
  locked: stored('locked'),
  clipsContent: stored('clipsContent'),
  isMask: followed('isMask', 'is-mask', overriding('isMask')),
  maskType: followed('maskType', 'mask-type', overriding('maskType')),

  cornerRadius: {
    get: ({ node }): number | typeof MIXED => (node.independentCorners ? MIXED : node.cornerRadius),
    set(layer, radius: number | typeof MIXED) {
      if (typeof radius === 'symbol') return
      const every = Object.fromEntries(CORNERS.map((field) => [field, radius]))
      layer.change({ cornerRadius: radius, ...every, independentCorners: false })
    }
  },
  topLeftRadius: corner('topLeftRadius'),
  bottomLeftRadius: corner('bottomLeftRadius'),
  topRightRadius: corner('topRightRadius'),
  bottomRightRadius: corner('bottomRightRadius'),
  cornerSmoothing: stored('cornerSmoothing')
} satisfies PropertyTable

export const lookMethods = {
  setFillStyleIdAsync: styleLinkSetter('fill'),
  setStrokeStyleIdAsync: styleLinkSetter('stroke'),
  setEffectStyleIdAsync: styleLinkSetter('effect'),
  setGridStyleIdAsync: styleLinkSetter('grid'),
  setTextStyleIdAsync: styleLinkSetter('text'),

  // Kalka's own: a paint's color in OkHCL, which the paint keeps beside its RGB.
  getFillOkHCL: ({ node }, index = 0): OkHCLPayload | null => getFillOkHCL(node, index),
  setFillOkHCL(layer, color: OkHCLColor, index = 0): void {
    layer.requireEditable()
    const { documentColorSpace } = layer.scene
    layer.override(setNodeFillOkHCL(layer.node, index, color, documentColorSpace))
  },
  getStrokeOkHCL: ({ node }, index = 0): OkHCLPayload | null => getStrokeOkHCL(node, index),
  setStrokeOkHCL(layer, color: OkHCLColor, index = 0): void {
    layer.requireEditable()
    const { documentColorSpace } = layer.scene
    layer.override(setNodeStrokeOkHCL(layer.node, index, color, documentColorSpace))
  },

  /**
   * The layer's CSS, property to value, as Figma's `getCSSAsync` gives it. In Kalka it is the
   * CSS the layer is drawn with: what its fields write, and the CSS kept as written beside them.
   */
  getCSSAsync: async ({ scene, node }): Promise<Record<string, string>> =>
    layerCSS(node, scene.getNode(node.parentId ?? ''))
} satisfies MethodTable
