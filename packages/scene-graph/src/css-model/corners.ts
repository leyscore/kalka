import {
  cornerRadii,
  drawSmoothBox,
  nodeHasSmoothCorners,
  type CornerRadii
} from '../geometry/corners'
import type { SceneNode } from '../types'
import { borderInset } from './stroke'
import type { FieldCSS, PropertyFamily } from './types'

const px = (value: number) => `${Math.round(value * 100) / 100}px`

/** A place along a side, from its nearer end, so the corners keep their form if it grows. */
function along(value: number, side: number): string {
  if (value <= side / 2) return px(value)
  const fromEnd = px(side - value)
  return fromEnd === '0px' ? '100%' : `calc(100% - ${fromEnd})`
}

/** A smoothed outline as a CSS shape, which counts from the corner of its own box. */
function smoothShape(width: number, height: number, radii: CornerRadii, smoothing: number): string {
  const at = (x: number, y: number) => `${along(x, width)} ${along(y, height)}`
  const steps: string[] = []
  drawSmoothBox(
    {
      moveTo: (x, y) => steps.push(`from ${at(x, y)}`),
      lineTo: (x, y) => steps.push(`line to ${at(x, y)}`),
      cubicTo: (x1, y1, x2, y2, x, y) =>
        steps.push(`curve to ${at(x, y)} with ${at(x1, y1)} / ${at(x2, y2)}`),
      arcTo: (radius, x, y) => steps.push(`arc to ${at(x, y)} of ${px(radius)} cw`)
    },
    [0, 0, width, height],
    radii,
    smoothing
  )
  return `shape(${steps.join(', ')}, close)`
}

/**
 * Whether a shape would cost the layer more than its corners gain: a background blur fills its
 * whole box under one, and a dashed border turns solid.
 */
function losesToShape(node: SceneNode, hasBorder: boolean): boolean {
  const blursBehind = node.effects.some(
    ({ type, visible }) => visible && (type === 'BACKGROUND_BLUR' || type === 'GLASS')
  )
  return blursBehind || (hasBorder && node.dashPattern.length > 0)
}

const RADII = ['topLeftRadius', 'topRightRadius', 'bottomRightRadius', 'bottomLeftRadius'] as const

/** Whether a radius is written as a token, whose value a shape's fixed lengths would not follow. */
function radiusFromToken(node: SceneNode, css: FieldCSS): boolean {
  const fields = node.independentCorners ? RADII : (['cornerRadius'] as const)
  return fields.some((field) => css(field, px(node[field])) !== px(node[field]))
}

/**
 * Smoothed corners, drawn along Figma's own curve. A browser without `border-shape` leaves the
 * declaration out and keeps the layer's `border-radius`, so its corners stay round.
 */
export const smoothCorners: PropertyFamily = {
  name: 'smooth corners',
  fields: [
    'type',
    'cornerSmoothing',
    'independentCorners',
    'cornerRadius',
    'topLeftRadius',
    'topRightRadius',
    'bottomRightRadius',
    'bottomLeftRadius',
    'width',
    'height'
  ],
  properties: ['border-shape'],
  write(style, node, { css }) {
    const { width, height, cornerSmoothing } = node
    if (node.type === 'ELLIPSE' || !nodeHasSmoothCorners(node) || width <= 0 || height <= 0) return
    const [top, right, bottom, left] = (['top', 'right', 'bottom', 'left'] as const).map((side) =>
      borderInset(node, side)
    )
    const hasBorder = top + right + bottom + left > 0
    if (losesToShape(node, hasBorder) || radiusFromToken(node, css)) return
    const radii = cornerRadii(node)
    const outer = smoothShape(width, height, radii, cornerSmoothing)
    if (!hasBorder) {
      style['border-shape'] = outer
      return
    }
    // A border fills what lies between the shape of its outer edge and that of its inner one.
    const innerWidth = width - left - right
    const innerHeight = height - top - bottom
    if (innerWidth <= 0 || innerHeight <= 0) return
    const within: CornerRadii = [
      radii[0] - Math.max(top, left),
      radii[1] - Math.max(top, right),
      radii[2] - Math.max(bottom, right),
      radii[3] - Math.max(bottom, left)
    ].map((radius) => Math.max(0, radius)) as CornerRadii
    style['border-shape'] =
      `${outer} ${smoothShape(innerWidth, innerHeight, within, cornerSmoothing)}`
  }
}
