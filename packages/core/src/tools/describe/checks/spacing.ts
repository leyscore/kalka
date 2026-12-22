import { uniq } from 'es-toolkit/array'
import { sum } from 'es-toolkit/math'

import {
  isContainer,
  isFlex,
  looksLikeButton,
  paddings,
  showsPaint,
  type Check
} from '#core/tools/describe/subject'

const SMALLEST_STEP = 4

const snapped = (distance: number, step: number): number => Math.round(distance / step) * step

export const gapOffGrid: Check = function* ({ layer: { itemSpacing: gap }, grid }) {
  if (gap <= 0 || gap % grid === 0) return
  yield {
    severity: 'warning',
    message: `Gap ${gap} not on ${grid}px grid`,
    suggestion: String(snapped(gap, grid))
  }
}

export const gapOverPadding: Check = function* ({ layer }) {
  const padding = Math.min(...paddings(layer))
  if (!isFlex(layer) || padding <= 0 || layer.itemSpacing <= padding * 2) return
  yield {
    severity: 'warning',
    message: `Gap ${layer.itemSpacing} >> padding ${padding} in "${layer.name}"`,
    suggestion: 'Gap should usually be ≤ padding'
  }
}

/** Reports the first distance that is off, as the others tend to be off with it. */
export const spacingOffStep: Check = function* ({ layer }) {
  if (!isFlex(layer)) return
  const off = [layer.itemSpacing, ...paddings(layer)].find(
    (distance) => distance > 0 && distance % SMALLEST_STEP !== 0
  )
  if (off === undefined) return
  yield {
    severity: 'warning',
    message: `Spacing ${off} in "${layer.name}" off ${SMALLEST_STEP}px grid`,
    suggestion: `Use ${snapped(off, SMALLEST_STEP)}`
  }
}

export const unevenSiblings: Check = function* ({ layer, flow }) {
  const siblings = flow.filter(isFlex)
  if (!isFlex(layer) || siblings.length < 3) return
  const totals = uniq(siblings.map((sibling) => sum(paddings(sibling))))
  const gaps = uniq(siblings.map((sibling) => sibling.itemSpacing)).filter((gap) => gap > 0)
  for (const [what, one, values] of [
    ['padding', 'padding', totals],
    ['gaps', 'gap', gaps]
  ] as const) {
    if (values.length <= 2) continue
    yield {
      severity: 'warning',
      message: `Inconsistent ${what} across siblings in "${layer.name}" (${values.join(', ')})`,
      suggestion: `Use same ${one} for similar containers`
    }
  }
}

export const textWithoutPadding: Check = function* ({ layer, children }) {
  if (!isContainer(layer) || !isFlex(layer) || layer.childIds.length < 3) return
  if (sum(paddings(layer)) > 0 || !showsPaint(layer.fills)) return
  if (!children.some(({ type }) => type === 'TEXT')) return
  yield {
    severity: 'warning',
    message: `"${layer.name}" has text content with fill but no padding`,
    suggestion: 'Add p={16} or px={16} py={12}'
  }
}

export const tightButton: Check = function* ({ layer }) {
  if (!looksLikeButton(layer) || !isFlex(layer)) return
  if (layer.paddingLeft + layer.paddingRight !== 0) return
  yield {
    severity: 'warning',
    message: `Button "${layer.name}" has no horizontal padding`,
    suggestion: 'Add px={16} or px={12}'
  }
}

export const topHeavyRow: Check = function* ({ layer, children }) {
  const { layoutMode, counterAxisAlign, height, paddingTop, paddingBottom, childIds } = layer
  if (!isContainer(layer) || layoutMode !== 'HORIZONTAL' || counterAxisAlign !== 'MIN') return
  if (height <= 60 || childIds.length > 5) return
  const room = height - paddingTop - paddingBottom
  const tallest = Math.max(0, ...children.map((child) => child.height))
  if (room <= 50 || tallest <= 0 || tallest >= room * 0.6) return
  yield {
    severity: 'warning',
    message: `"${layer.name}" row children top-aligned with large empty space below`,
    suggestion: 'Add items="center" to vertically center content'
  }
}
