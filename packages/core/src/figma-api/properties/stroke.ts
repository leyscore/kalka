import { newStrokeGeometry, type SceneNode, type Stroke } from '@kalka/scene-graph'
import { copyStroke } from '@kalka/scene-graph/copy'

import {
  brushFromFigma,
  drawsAlongPath,
  figmaComplexStroke,
  figmaVariableWidth,
  widthProfileFromFigma,
  type FigmaComplexStrokeProperties,
  type FigmaVariableWidthStrokeProperties
} from '#core/figma-api/complex-strokes'
import { stored, type PropertyTable, type Writable } from '#core/figma-api/property'

/** Kalka draws width profiles and brushes along vectors and lines only. */
function requirePath(node: SceneNode, property: string): void {
  if (drawsAlongPath(node)) return
  throw new TypeError(`${property}: Kalka draws this on vectors and lines, not on a ${node.type}`)
}

/**
 * What Figma keeps on the layer, with or without strokes, and Kalka on each stroke too: setting it
 * sets it for every stroke and for those to come.
 */
function geometry<Value extends number | string>(
  part: 'align' | 'weight',
  field: 'strokeAlign' | 'strokeWeight'
): Writable<Value> {
  return {
    get: ({ node }) => newStrokeGeometry(node)[part] as Value,
    set(layer, value) {
      const strokes = layer.node.strokes.map((stroke) => ({ ...copyStroke(stroke), [part]: value }))
      layer.override({ [field]: value, strokes }, ['strokes', field])
    }
  }
}

/** How strokes end or turn, on the layer and on each of its strokes. */
function ending(
  part: keyof Pick<Stroke, 'cap' | 'join'>,
  field: 'strokeCap' | 'strokeJoin'
): Writable<string> {
  return {
    get: ({ node }) => node[field],
    set(layer, value) {
      const strokes = layer.node.strokes.map((stroke) => ({ ...stroke, [part]: value }))
      layer.change({ [field]: value, strokes })
    }
  }
}

/** The weight of one side, which from then on differs from the others'. */
function side(
  field: 'borderBottomWeight' | 'borderLeftWeight' | 'borderRightWeight' | 'borderTopWeight'
): Writable<number> {
  return {
    get: ({ node }) => node[field],
    set: (layer, weight) => layer.override({ [field]: weight, independentStrokeWeights: true })
  }
}

export const strokeProperties = {
  strokeWeight: geometry<number>('weight', 'strokeWeight'),
  strokeTopWeight: side('borderTopWeight'),
  strokeRightWeight: side('borderRightWeight'),
  strokeBottomWeight: side('borderBottomWeight'),
  strokeLeftWeight: side('borderLeftWeight'),
  strokeAlign: geometry<string>('align', 'strokeAlign'),
  strokeCap: ending('cap', 'strokeCap'),
  strokeJoin: ending('join', 'strokeJoin'),
  strokeMiterLimit: stored('strokeMiterLimit'),
  dashPattern: {
    get: ({ node }): readonly number[] => Object.freeze([...node.dashPattern]),
    set: (layer, lengths: readonly number[]) => layer.change({ dashPattern: [...lengths] })
  },
  variableWidthStrokeProperties: {
    get: ({ node }): FigmaVariableWidthStrokeProperties | null => figmaVariableWidth(node),
    set(layer, given: unknown) {
      const strokeWidthProfile = widthProfileFromFigma(given)
      requirePath(layer.node, 'variableWidthStrokeProperties')
      layer.change({ strokeWidthProfile })
    }
  },
  complexStrokeProperties: {
    get: ({ node }): FigmaComplexStrokeProperties => figmaComplexStroke(node),
    set(layer, given: unknown) {
      const strokeBrush = brushFromFigma(given, layer.node.strokeBrush)
      if (strokeBrush) requirePath(layer.node, 'complexStrokeProperties')
      layer.change({ strokeBrush })
    }
  }
} satisfies PropertyTable
