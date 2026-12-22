import { colorDistance, colorToHex } from '@kalka/scene-graph/color'

import {
  isContainer,
  isFlex,
  looksLikeButton,
  paddings,
  showsImage,
  showsPaint,
  solidFill,
  type Check
} from '#core/tools/describe/subject'

/** Paint fainter than this is as good as missing. */
const FAINTEST_FILL = 0.15
const FAINTEST_STROKE = 0.2

const ADD_PAINT = 'Add bg="#hex" or stroke="#hex"'

const percent = (share: number): string => `${Math.round(share * 100)}%`

const DRAWN_SHAPES = new Set(['ELLIPSE', 'LINE', 'POLYGON', 'RECTANGLE', 'STAR'])

export const emptyFrame: Check = function* ({ layer }) {
  if (isContainer(layer) && layer.fills.length === 0 && layer.childIds.length === 0) {
    yield { severity: 'warning', message: 'Empty frame with no fill' }
  }
}

export const unpaintedShape: Check = function* ({ layer }) {
  if (!DRAWN_SHAPES.has(layer.type)) return
  if (showsPaint(layer.fills) || showsPaint(layer.strokes)) return
  yield {
    severity: 'error',
    message: `${layer.type} "${layer.name}" has no fill and no stroke — invisible`,
    suggestion: ADD_PAINT
  }
}

export const emptyIcon: Check = function* ({ layer, children }) {
  const { width, height } = layer
  if (!isContainer(layer) || Math.max(width, height) > 48 || layer.childIds.length === 0) return
  const drawn = children.some(({ type, fills, strokes }) =>
    [type === 'TEXT', showsPaint(fills), showsPaint(strokes)].includes(true)
  )
  if (drawn || showsPaint(layer.fills) || showsPaint(layer.strokes)) return
  yield {
    severity: 'warning',
    message: `Icon-sized frame "${layer.name}" (${width}×${height}) has no visible content`,
    suggestion: ADD_PAINT
  }
}

export const smallTouchTarget: Check = function* ({ layer }) {
  if (!looksLikeButton(layer) || layer.width >= 44) return
  yield {
    severity: 'error',
    message: `Touch target too small (${layer.width}×${layer.height})`,
    suggestion: 'Min 44×44'
  }
}

export const halfStroke: Check = function* ({ layer: { name, strokes } }) {
  if (strokes.length === 0) return
  const seen = showsPaint(strokes)
  if (seen === strokes.some(({ weight }) => weight > 0)) return
  yield seen
    ? {
        severity: 'warning',
        message: `"${name}" has stroke color but zero weight`,
        suggestion: 'Set strokeWidth={1} or remove stroke'
      }
    : {
        severity: 'warning',
        message: `"${name}" has stroke weight but no visible stroke`,
        suggestion: 'Add stroke="#hex" or remove strokeWidth'
      }
}

export const unclippedImage: Check = function* ({ layer, children }) {
  const { cornerRadius, clipsContent } = layer
  if (!isContainer(layer) || clipsContent || cornerRadius <= 0) return
  const pill = cornerRadius >= Math.min(layer.width, layer.height) / 2 - 1
  if (!pill || !children.some(showsImage)) return
  yield {
    severity: 'error',
    message: `"${layer.name}" is circular/pill but not clipping — image children will overflow rounded corners`,
    suggestion: 'Add overflow="hidden"'
  }
}

export const lostInParent: Check = function* ({ layer, graph }) {
  if (layer.type === 'TEXT' || !layer.parentId) return
  const parent = graph.getNode(layer.parentId)
  const under = parent && solidFill(parent)
  const over = solidFill(layer)
  if (!under || !over || colorDistance(over.color, under.color) >= 3) return
  yield {
    severity: 'error',
    message: `"${layer.name}" fill ${colorToHex(over.color)} matches parent "${parent.name}" — invisible border`,
    suggestion: 'Use a different fill color or remove fill'
  }
}

export const missingImage: Check = function* ({ layer, children }) {
  if (!isContainer(layer) || !layer.clipsContent || showsPaint(layer.fills)) return
  if (!/poster|avatar|image|thumb|photo|cover|banner/i.test(layer.name)) return
  if (children.some(showsImage)) return
  yield {
    severity: 'warning',
    message: `"${layer.name}" looks like an image container but has no image or placeholder fill`,
    suggestion: 'Add bg="#hex" as placeholder color'
  }
}

export const faintPaint: Check = function* ({ layer: { fills, strokes } }) {
  for (const { visible, type, color, opacity } of fills) {
    if (!visible || type !== 'SOLID' || opacity >= FAINTEST_FILL) continue
    yield {
      severity: 'error',
      message: `Near-invisible fill ${colorToHex(color)} at ${percent(opacity)}`,
      suggestion: `Increase to ≥${percent(FAINTEST_FILL)}`
    }
  }
  for (const { visible, opacity } of strokes) {
    if (!visible || opacity >= FAINTEST_STROKE) continue
    yield {
      severity: 'error',
      message: `Near-invisible stroke at ${percent(opacity)}`,
      suggestion: `Increase to ≥${percent(FAINTEST_STROKE)}`
    }
  }
}

/** Nested corners look concentric when the inner radius is the outer one less the padding. */
export const mismatchedRadius: Check = function* ({ layer, flow }) {
  const outer = layer.cornerRadius
  const padding = Math.min(...paddings(layer))
  if (!isFlex(layer) || outer <= 0 || padding <= 0) return
  const concentric = Math.max(0, outer - padding)
  const suggestion = `Use rounded={${concentric}}`
  const tolerance = 2
  for (const { name, cornerRadius: inner } of flow) {
    if (inner <= 0) continue
    if (inner > outer + tolerance) {
      const message = `"${name}" radius ${inner} > parent ${outer}`
      yield { severity: 'warning', message, suggestion }
    } else if (inner > concentric + tolerance) {
      const message = `"${name}" radius ${inner} should be ${concentric} (parent ${outer} − padding ${padding})`
      yield { severity: 'info', message, suggestion }
    }
  }
}
