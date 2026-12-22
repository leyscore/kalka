import { parseCSSNumber } from '../css'
import { turningPoint } from '../geometry'
import { layoutSizingInParent } from '../layout-sizing'
import { stacksFirstOnTop } from '../stacking'
import { resolveNodeTextDirection } from '../text-direction'
import type { SceneNode } from '../types'
import { acrossCell, crossAxis, mainAxis, ownCrossAxis } from './alignment'
import { pickStyle } from './from-css'
import { addGridContainer, addGridPlacement } from './grid'
import { layerTransformFromCSS } from './paint-from-css'
import {
  type CSSDeclarations,
  declare,
  type FieldCSS,
  type PropertyFamily,
  firstCSSNumber,
  hugsAlongItsAxis,
  laysOutChildren,
  px
} from './types'

/** Whether a layer fills its flex parent's main axis, sharing the free space with its peers. */
function growsAlongParent(node: SceneNode, parent: SceneNode | undefined): boolean {
  if (!parent || (parent.layoutMode !== 'HORIZONTAL' && parent.layoutMode !== 'VERTICAL'))
    return false
  if (node.layoutPositioning === 'ABSOLUTE') return false
  const axis = parent.layoutMode === 'HORIZONTAL' ? 'HORIZONTAL' : 'VERTICAL'
  return node.layoutGrow > 0 || layoutSizingInParent(parent, node, axis) === 'FILL'
}

/**
 * A layer's turn and flips as a CSS `transform`, in the order the canvas applies them
 * (`getNodeLocalMatrix`): the layer turns about its center, or a line about where it starts, and
 * then mirrors about its center.
 */
function layerTransformToCSS(node: SceneNode): string | undefined {
  const turn = node.rotation !== 0 ? `rotate(${node.rotation}deg)` : undefined
  if (!node.flipX && !node.flipY) return turn
  const flip = `scale(${node.flipX ? -1 : 1}, ${node.flipY ? -1 : 1})`
  const origin = turningPoint(node)
  const dx = node.width / 2 - origin.x
  const dy = node.height / 2 - origin.y
  // A line's transform starts where it does, so its flip moves to its center and back.
  const mirror =
    dx === 0 && dy === 0
      ? flip
      : `translate(${dx}px, ${dy}px) ${flip} translate(${-dx}px, ${-dy}px)`
  return turn ? `${mirror} ${turn}` : mirror
}

/**
 * Styles a layer takes from its parent's layout, and its own rotation and flips. Auto layout never
 * squeezes a layer below its size; fill shares the free space equally, from nothing, and may go
 * below its content as Figma's does. That zero minimum is the projection's, not the layer's.
 */
export const layoutChild: PropertyFamily = {
  name: 'layout child',
  dependsOnParent: true,
  fields: [
    'layoutAlignSelf',
    'layoutPositioning',
    'layoutGrow',
    'gridPosition',
    'gridChildHorizontalAlign',
    'rotation',
    'flipX',
    'flipY',
    'type',
    'layoutMode',
    'minWidth',
    'minHeight'
  ],
  properties: [
    'align-self',
    'flex-grow',
    'flex-basis',
    'flex-shrink',
    'grid-column',
    'grid-column-start',
    'grid-row',
    'grid-row-start',
    'justify-self',
    'transform',
    'transform-origin'
  ],
  write(style, node, { parent }) {
    declare(style, { 'align-self': ownCrossAxis.write(node.layoutAlignSelf) })
    if (parent?.layoutMode === 'GRID') {
      addGridPlacement(style, node)
      declare(style, { 'justify-self': acrossCell.write(node.gridChildHorizontalAlign) })
    } else if (parent && parent.layoutMode !== 'NONE' && node.layoutPositioning !== 'ABSOLUTE') {
      const minimum = parent.layoutMode === 'HORIZONTAL' ? 'min-width' : 'min-height'
      if (!growsAlongParent(node, parent)) style['flex-shrink'] = '0'
      else if (hugsAlongItsAxis(parent)) {
        // A parent that hugs has no space to share: the child keeps its own size. One that is
        // also stretched or grown by its own parent, which wins over hugging as in Figma, is
        // narrower than its content, and the child shrinks to what is left.
        style['flex-grow'] = '1'
        style[minimum] ??= '0px'
      } else {
        style['flex-grow'] = '1'
        style['flex-basis'] = '0px'
        style[minimum] ??= '0px'
      }
    }
    // Figma's "First on top": the first child of the auto layout frame draws over the next. The
    // family does not own `z-index`, so one a layer was imported with stays in its own CSS.
    if (parent && stacksFirstOnTop(parent)) {
      const index = parent.childIds.indexOf(node.id)
      if (index !== -1) style['z-index'] = String(parent.childIds.length - index)
    }
    const transform = layerTransformToCSS(node)
    if (transform) {
      style.transform = transform
      // CSS turns a box about its center, as the layers do, except a line, which turns about
      // where it starts.
      if (node.type === 'LINE') {
        const origin = turningPoint(node)
        style['transform-origin'] = `${origin.x}px ${origin.y}px`
      }
    }
  },
  read(style, node, { projected }) {
    const alignSelf = ownCrossAxis.read(pickStyle(style, 'align-self'))
    if (alignSelf !== 'AUTO') node.layoutAlignSelf = alignSelf

    node.gridChildHorizontalAlign = acrossCell.read(pickStyle(style, 'justify-self'))

    const grow = parseCSSNumber(pickStyle(style, 'flex-grow'))
    if (grow !== null && grow > 0) node.layoutGrow = grow

    const transform = layerTransformFromCSS(pickStyle(style, 'transform'))
    if (transform) {
      node.rotation = transform.rotation
      node.flipX = transform.flipX
      node.flipY = transform.flipY
    }

    const parent = projected?.parent
    if (!laysOutChildren(parent) || parent.layoutMode === 'GRID' || node.layoutGrow <= 0) return
    const row = parent.layoutMode === 'HORIZONTAL'
    if (style[row ? 'min-width' : 'min-height'] !== '0px') return
    if (row) node.minWidth = null
    else node.minHeight = null
  }
}

export const direction: PropertyFamily = {
  name: 'direction',
  fields: ['layoutDirection'],
  properties: ['direction'],
  write(style, node) {
    // Direction passes down in CSS: a frame set left to right says so, for the frames around it.
    if (node.layoutDirection !== 'AUTO') style.direction = node.layoutDirection.toLowerCase()
  },
  read(style, node) {
    const written = pickStyle(style, 'direction')
    if (written === 'rtl') node.layoutDirection = 'RTL'
    if (written === 'ltr') node.layoutDirection = 'LTR'
  }
}

/** Text runs in the direction its characters set unless the layer says otherwise. */
export const textDirection: PropertyFamily = {
  name: 'text direction',
  fields: ['textDirection', 'text'],
  properties: ['direction'],
  write(style, node) {
    if (resolveNodeTextDirection(node) === 'RTL') style.direction = 'rtl'
  }
}

/** The properties for the space between children, and for the space between the rows of a wrap. */
function gapProperties({ layoutMode }: SceneNode): [between: string, across: string] {
  return layoutMode === 'HORIZONTAL' ? ['column-gap', 'row-gap'] : ['row-gap', 'column-gap']
}

function writeFlexGap(style: CSSDeclarations, node: SceneNode, css: FieldCSS): void {
  const { itemSpacing } = node
  // Figma leaves the spacing across unset while it follows the one between children.
  const counterSpacing = Number.isFinite(node.counterAxisSpacing)
    ? node.counterAxisSpacing
    : itemSpacing
  const item = itemSpacing > 0 ? css('itemSpacing', px(itemSpacing)) : undefined
  const counter = counterSpacing > 0 ? css('counterAxisSpacing', px(counterSpacing)) : undefined
  // Without a wrap there is a single row, and nothing across it to space out.
  const single = counterSpacing === itemSpacing || (!counter && node.layoutWrap !== 'WRAP')
  const [between, across] = gapProperties(node)
  declare(style, single ? { gap: item } : { [between]: item, [across]: counter })
}

function readFlexGap(style: CSSDeclarations, node: SceneNode): void {
  const [between, across] = gapProperties(node)
  node.itemSpacing = firstCSSNumber(style, between, 'gap') ?? 0
  const spacingAcross =
    node.layoutWrap === 'WRAP'
      ? firstCSSNumber(style, across, 'gap')
      : firstCSSNumber(style, across)
  node.counterAxisSpacing = spacingAcross ?? 0
}

/** Each padding with the properties that set it, the most specific first. */
const PADDINGS = [
  ['paddingTop', 'padding-top', 'padding-block'],
  ['paddingRight', 'padding-right', 'padding-inline'],
  ['paddingBottom', 'padding-bottom', 'padding-block'],
  ['paddingLeft', 'padding-left', 'padding-inline']
] as const

/** The fewest declarations that set the padding. Those of 0 are left out. */
function writePadding(style: CSSDeclarations, node: SceneNode, css: FieldCSS): void {
  // They are compared as CSS: a variable isn't the same as a number it happens to equal.
  const sides = PADDINGS.map(([field, side, axis]) => {
    const value = css(field, px(node[field]))
    return { side, axis, value: value === px(0) ? undefined : value }
  })
  const [top, right, bottom, left] = sides.map(({ value }) => value)
  if (top !== bottom || left !== right)
    declare(style, Object.fromEntries(sides.map(({ side, value }) => [side, value])))
  else if (top === right) declare(style, { padding: top })
  else declare(style, Object.fromEntries(sides.map(({ axis, value }) => [axis, value])))
}

function readPadding(style: CSSDeclarations, node: SceneNode): void {
  for (const [field, side, axis] of PADDINGS)
    node[field] = firstCSSNumber(style, side, axis, 'padding') ?? 0
}

/** Auto layout is flexbox, grid layout is CSS grid; either way padding insets the children. */
export const container: PropertyFamily = {
  name: 'layout container',
  fields: [
    'layoutMode',
    'primaryAxisAlign',
    'counterAxisAlign',
    'layoutWrap',
    'counterAxisAlignContent',
    'itemSpacing',
    'counterAxisSpacing',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'gridTemplateColumns',
    'gridTemplateRows',
    'gridColumnGap',
    'gridRowGap'
  ],
  properties: [
    'display',
    'flex-direction',
    'justify-content',
    'align-items',
    'flex-wrap',
    'align-content',
    'gap',
    'row-gap',
    'column-gap',
    'grid-template-columns',
    'grid-template-rows',
    'padding',
    'padding-block',
    'padding-inline',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left'
  ],
  write(style, node, { css }) {
    if (node.layoutMode === 'NONE') return
    if (node.layoutMode === 'GRID') addGridContainer(style, node, css)
    else {
      declare(style, {
        display: 'flex',
        'flex-direction': node.layoutMode === 'VERTICAL' ? 'column' : undefined,
        'justify-content': mainAxis.write(node.primaryAxisAlign),
        'align-items': crossAxis.write(node.counterAxisAlign)
      })
      if (node.layoutWrap === 'WRAP') {
        style['flex-wrap'] = 'wrap'
        // Figma packs wrapped rows at the start; flexbox would spread them over a taller box.
        style['align-content'] =
          node.counterAxisAlignContent === 'SPACE_BETWEEN' ? 'space-between' : 'flex-start'
      }
      writeFlexGap(style, node, css)
    }
    writePadding(style, node, css)
  },
  read(style, node) {
    readPadding(style, node)
    const display = pickStyle(style, 'display')
    if (display !== 'flex' && display !== 'inline-flex') return
    node.layoutMode = pickStyle(style, 'flex-direction') === 'column' ? 'VERTICAL' : 'HORIZONTAL'
    node.primaryAxisAlign = mainAxis.read(pickStyle(style, 'justify-content'))
    node.counterAxisAlign = crossAxis.read(pickStyle(style, 'align-items'))
    node.layoutWrap = pickStyle(style, 'flex-wrap') === 'wrap' ? 'WRAP' : 'NO_WRAP'
    node.counterAxisAlignContent =
      pickStyle(style, 'align-content') === 'space-between' ? 'SPACE_BETWEEN' : 'AUTO'
    readFlexGap(style, node)
  }
}
