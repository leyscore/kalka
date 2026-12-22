import type { GridTrack, SceneNode } from '../types'
import { type CSSDeclarations, declare, type FieldCSS, px } from './types'

function trackSize({ sizing, value }: GridTrack): string {
  switch (sizing) {
    case 'FIXED':
      return px(value)
    case 'FR':
      return `${value}fr`
    default:
      return 'auto'
  }
}

/** A grid template, or undefined without tracks, which leaves them to the browser. */
function template(tracks: readonly GridTrack[]): string | undefined {
  if (tracks.length === 0) return undefined
  const sizes = tracks.map(trackSize)
  // Tailwind's `grid-cols-N`: unlike a plain 1fr, these tracks don't grow with their content.
  if (sizes.every((size) => size === '1fr')) return `repeat(${sizes.length}, minmax(0, 1fr))`
  return sizes.join(' ')
}

export function addGridContainer(style: CSSDeclarations, node: SceneNode, css: FieldCSS): void {
  const gap = (field: 'gridColumnGap' | 'gridRowGap') =>
    node[field] > 0 ? css(field, px(node[field])) : undefined
  declare(style, {
    display: 'grid',
    'grid-template-columns': template(node.gridTemplateColumns),
    'grid-template-rows': template(node.gridTemplateRows),
    'column-gap': gap('gridColumnGap'),
    'row-gap': gap('gridRowGap')
  })
}

/** Where a layer is in its parent's grid. A line of 0 leaves the choice to the browser. */
export function addGridPlacement(style: CSSDeclarations, { gridPosition }: SceneNode): void {
  if (!gridPosition) return
  const { column, columnSpan, row, rowSpan } = gridPosition
  const place = (axis: 'column' | 'row', line: number, span: number) =>
    declare(style, {
      // The span resets the line that the layer starts at, so it goes first.
      [`grid-${axis}`]: span > 1 ? `span ${span} / span ${span}` : undefined,
      [`grid-${axis}-start`]: line > 0 ? `${line}` : undefined
    })
  place('column', column, columnSpan)
  place('row', row, rowSpan)
}
