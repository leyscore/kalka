import { SIZE_FIELDS } from '../fields/geometry'
import { layoutSizingInParent } from '../layout-sizing'
import type { SceneNode } from '../types'
import { pickStyle } from './from-css'
import { constrainedSize } from './position'
import {
  type CSSDeclarations,
  type PropertyFamily,
  firstCSSNumber,
  hugsAlongItsAxis,
  laysOutChildren,
  px
} from './types'

type Axis = 'width' | 'height'

/** Whether a layer is as large as its content along an axis, which CSS then leaves unsaid. */
export function hugs(node: SceneNode, axis: Axis): boolean {
  if (node.type === 'TEXT') {
    const grows = node.textAutoResize
    return grows === 'WIDTH_AND_HEIGHT' || (grows === 'HEIGHT' && axis === 'height')
  }
  if (node.layoutMode === 'NONE') return false
  // A grid sizes like a row: its columns along the primary axis (`layoutSizing`).
  const mainAxis = node.layoutMode === 'VERTICAL' ? 'height' : 'width'
  return node[axis === mainAxis ? 'primaryAxisSizing' : 'counterAxisSizing'] === 'HUG'
}

/**
 * Whether a layer fills an axis, which a fixed CSS size would prevent: across a flex parent by
 * stretching, along it by growing from a zero basis, or either axis of a grid cell.
 */
function stretches(node: SceneNode, parent: SceneNode | undefined, axis: Axis): boolean {
  const sizing = layoutSizingInParent(parent, node, axis === 'width' ? 'HORIZONTAL' : 'VERTICAL')
  if (sizing !== 'FILL' || parent === undefined) return false
  const along = (parent.layoutMode === 'HORIZONTAL') === (axis === 'width')
  return !(along && hugsAlongItsAxis(parent))
}

/** Whether the layer fills its parent along an axis, which leaves the CSS size unset. */
function fillsAxis(node: SceneNode, parent: SceneNode | undefined, axis: Axis) {
  if (!laysOutChildren(parent)) return false
  if (parent.layoutMode === 'GRID') return true
  const along = (parent.layoutMode === 'HORIZONTAL') === (axis === 'width')
  return along ? node.layoutGrow > 0 : node.layoutAlignSelf === 'STRETCH'
}

/** Width over height, from `16 / 9` or `1.5`. Null for `auto`, and for what has no such ratio. */
function aspectRatioFromCSS(value = ''): number | null {
  const [width, height = 1, ...more] = value
    .split('/')
    .map((side) => Number.parseFloat(side))
    .filter(Number.isFinite)
  return width > 0 && height > 0 && more.length === 0 ? width / height : null
}

/**
 * Projected CSS leaves a size unset where the layer hugs its content: an auto layout frame hugs
 * on the axes it does not fill, and text sizes itself on the axes its CSS leaves open.
 */
function readContentSizing(
  node: SceneNode,
  style: CSSDeclarations,
  parent: SceneNode | undefined
): void {
  const unsized = (axis: Axis) => !(axis in style) && !fillsAxis(node, parent, axis)
  if (node.type === 'TEXT') {
    if (unsized('width') && unsized('height')) node.textAutoResize = 'WIDTH_AND_HEIGHT'
    else if (unsized('height')) node.textAutoResize = 'HEIGHT'
    return
  }
  if (node.layoutMode === 'NONE') return
  const row = node.layoutMode !== 'VERTICAL'
  if (unsized(row ? 'width' : 'height')) node.primaryAxisSizing = 'HUG'
  if (unsized(row ? 'height' : 'width')) node.counterAxisSizing = 'HUG'
}

/** What tells whether a layer hugs its content, stretches in its parent or keeps its size. */
const CONTENT_SIZING_FIELDS = [
  'type',
  'layoutMode',
  'layoutGrow',
  'layoutAlignSelf',
  'primaryAxisSizing',
  'counterAxisSizing',
  'textAutoResize',
  ...SIZE_FIELDS
] as const

/**
 * A layer's size: fixed on the axes the design fixes, and left to the content where the layer
 * hugs it (an auto layout frame set to Hug, or auto-sizing text), so the page grows with it.
 * Reading it back waits for the layout (see `readContentSizing`), which comes later in the table.
 */
export const size: PropertyFamily = {
  name: 'size',
  dependsOnParent: true,
  fields: [
    ...CONTENT_SIZING_FIELDS,
    'layoutPositioning',
    'horizontalConstraint',
    'verticalConstraint'
  ],
  properties: ['width', 'height', 'aspect-ratio'],
  write(style, node, { parent, css }) {
    const sized = (axis: Axis) =>
      node[axis] > 0 && !hugs(node, axis) && !stretches(node, parent, axis)
    for (const axis of ['width', 'height'] as const) {
      // Absolutely positioned in auto layout, Left and right or Scale size the layer.
      const constrained = constrainedSize(node, parent, axis)
      if (constrained !== undefined) {
        if (constrained !== null) style[axis] = constrained
      } else if (sized(axis)) style[axis] = css(axis, px(node[axis]))
    }
  },
  read(style, node) {
    const width = firstCSSNumber(style, 'width')
    const height = firstCSSNumber(style, 'height')
    const ratio = aspectRatioFromCSS(pickStyle(style, 'aspect-ratio'))
    // A side that isn't set follows from the other one.
    if (width !== null) node.width = width
    else if (height !== null && ratio !== null) node.width = height * ratio
    if (height !== null) node.height = height
    else if (width !== null && ratio !== null) node.height = width / ratio
  }
}

/** Hug sizing, read once the layout mode and the parent's sizing of the layer are known. */
export const contentSizing: PropertyFamily = {
  name: 'content sizing',
  dependsOnParent: true,
  fields: CONTENT_SIZING_FIELDS,
  properties: [],
  read(style, node, { projected }) {
    if (projected) readContentSizing(node, style, projected.parent)
  }
}

const CONSTRAINTS = [
  ['min-width', 'minWidth'],
  ['max-width', 'maxWidth'],
  ['min-height', 'minHeight'],
  ['max-height', 'maxHeight']
] as const

export const sizeConstraints: PropertyFamily = {
  name: 'size constraints',
  fields: ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'],
  properties: CONSTRAINTS.map(([property]) => property),
  write(style, node, { css }) {
    for (const [property, field] of CONSTRAINTS) {
      const value = node[field]
      if (value !== null) style[property] = css(field, px(value))
    }
  },
  read(style, node) {
    for (const [property, field] of CONSTRAINTS) {
      const value = firstCSSNumber(style, property)
      if (value !== null) node[field] = value
    }
  }
}
