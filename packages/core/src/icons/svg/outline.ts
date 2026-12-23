import type { Element as XMLElement } from '@xmldom/xmldom'

import { numberOf } from './style'

type Element = Pick<XMLElement, 'getAttribute'>

/** An ellipse as two half turns, from its left end round to it again. */
function ellipse(cx: number, cy: number, rx: number, ry: number): string | null {
  if (rx <= 0 || ry <= 0) return null
  const halfTurnTo = (x: number) => `A${rx},${ry},0,1,0,${x},${cy}`
  return `M${cx - rx},${cy}${halfTurnTo(cx + rx)}${halfTurnTo(cx - rx)}Z`
}

function rectangle(element: Element): string | null {
  const [left, top] = [numberOf(element, 'x'), numberOf(element, 'y')]
  const [width, height] = [numberOf(element, 'width'), numberOf(element, 'height')]
  if (width <= 0 || height <= 0) return null
  const [right, bottom] = [left + width, top + height]

  const rx = Math.min(numberOf(element, 'rx'), width / 2)
  const ry = Math.min(numberOf(element, 'ry', rx), height / 2)
  if (rx <= 0 && ry <= 0) return `M${left},${top}H${right}V${bottom}H${left}Z`

  // A corner with only one radius is round, with that radius both ways.
  const [across, down] = [rx || ry, ry || rx]
  const cornerTo = (x: number, y: number) => `A${across},${down},0,0,1,${x},${y}`
  return [
    `M${left + across},${top}`,
    `H${right - across}${cornerTo(right, top + down)}`,
    `V${bottom - down}${cornerTo(right - across, bottom)}`,
    `H${left + across}${cornerTo(left, bottom - down)}`,
    `V${top + down}${cornerTo(left + across, top)}Z`
  ].join('')
}

/** The corner radius of a `<rect>`; undefined when its corners are not as round both ways. */
export function radiusOf(element: Element): number | undefined {
  const size = Math.min(numberOf(element, 'width'), numberOf(element, 'height'))
  const rx = numberOf(element, 'rx', numberOf(element, 'ry'))
  if (numberOf(element, 'ry', rx) !== rx) return undefined
  return Math.min(Math.max(rx, 0), size / 2)
}

/** The path through an element's `points`, or null when they are not at least two pairs. */
function throughPoints(element: Element): string | null {
  const numbers = (element.getAttribute('points') ?? '').trim().split(/[\s,]+/)
  if (numbers.length < 4 || numbers.length % 2 === 1) return null
  const steps = numbers.map((text, at) => `${at % 2 === 0 ? 'L' : ','}${Number(text)}`)
  return `M${steps.join('').slice(1)}`
}

/** How each shape element is written as a path; null for one that draws nothing. */
const OUTLINES: Readonly<Record<string, (element: Element) => string | null>> = {
  path: (element) => element.getAttribute('d'),
  rect: rectangle,
  circle(element) {
    const radius = numberOf(element, 'r')
    return ellipse(numberOf(element, 'cx'), numberOf(element, 'cy'), radius, radius)
  },
  ellipse(element) {
    const [rx, ry] = [numberOf(element, 'rx'), numberOf(element, 'ry')]
    return ellipse(numberOf(element, 'cx'), numberOf(element, 'cy'), rx, ry)
  },
  line(element) {
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((name) => numberOf(element, name))
    return `M${x1},${y1}L${x2},${y2}`
  },
  polyline: throughPoints,
  polygon(element) {
    const path = throughPoints(element)
    return path && `${path}Z`
  }
}

export function isShape(tag: string): boolean {
  return Object.hasOwn(OUTLINES, tag)
}

export function outlineOf(tag: string, element: Element): string | null {
  return OUTLINES[tag](element)
}
