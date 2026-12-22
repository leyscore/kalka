import type { Mat3 } from '@kalka/scene-graph/matrix'

import type { DesignElement, DesignNode } from '../types'
import { serializeNode } from './html'

/** A number as drawings write it, to a thousandth of a pixel. */
export const thousandths = (value: number) => Math.round(value * 1000) / 1000

export function svgElement(
  tagName: string,
  attrs: Record<string, string | number>,
  children: DesignNode[] = []
): DesignElement {
  const written = Object.entries(attrs).map(([name, value]) => [name, String(value)])
  return { type: 'element', tagName, attrs: Object.fromEntries(written), children }
}

/** `matrix(…)`, whose six numbers go column by column where a `Mat3` goes row by row. */
export function matrixTransform([a, c, e, b, d, f]: Mat3): string {
  return `matrix(${[a, b, c, d, e, f].map(thousandths).join(' ')})`
}

/** The area of a drawing that an image of it shows. */
export interface ViewBox {
  left: number
  top: number
  width: number
  height: number
}

/** A drawing as a CSS image: an SVG file inside its own `url(…)`, written as text. */
export function svgImage({ left, top, width, height }: ViewBox, drawing: DesignElement): string {
  const file = svgElement(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      width,
      height,
      viewBox: [left, top, width, height].join(' ')
    },
    [drawing]
  )
  return `url("data:image/svg+xml,${encodeURIComponent(serializeNode(file))}")`
}
