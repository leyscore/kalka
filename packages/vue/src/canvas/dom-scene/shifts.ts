import { LAYER_ID_ATTR } from '@kalka/dom-css/export'
import type { SceneNode } from '@kalka/scene-graph'
import { getNodeLocalMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'
import type { Size, Vector } from '@kalka/scene-graph/primitives'

/** What can draw an element away from its place. */
const MOVING = ['transform', 'translate', 'rotate', 'scale'] as const
/** Whether a page's code says any of it. */
const MAY_MOVE = new RegExp(MOVING.join('|'), 'i')

const LAYERS = `[${LAYER_ID_ATTR}]`
const MOVED_LAYERS = MOVING.map((name) => `${LAYERS}[style*="${name}:"]`).join(', ')

/** Elements that a transform moves although they stand in a line of text. */
const REPLACED = 'img, svg, video, canvas, iframe, object, input, select, textarea, button'

const PART = /calc\([^)]*\)|\S+/g
const TERM = /([-+]?)\s*(-?[\d.]+)(px|%)/g

/** A length as computed for `translate`: pixels, a share of the box's side, or the sum of both. */
function lengthOf(said: string | undefined, side: number): number {
  let length = 0
  for (const [, sign, amount, unit] of (said ?? '').matchAll(TERM)) {
    const value = Number(amount) * (unit === '%' ? side / 100 : 1)
    length += sign === '-' ? -value : value
  }
  return length
}

/** All that `transform`, `translate`, `rotate` and `scale` do to an element's box together. */
function transformOf(style: CSSStyleDeclaration, { width, height }: Size): DOMMatrix {
  const said = (value: string) => (value === 'none' ? '' : value)
  const [x, y] = said(style.translate).match(PART) ?? []
  const [originX = 0, originY = 0] = style.transformOrigin.split(' ').map(Number.parseFloat)
  const [scaleX = 1, scaleY = scaleX] = (said(style.scale).match(PART) ?? []).map(Number)
  const turn = /^-?[\d.]+deg$/.test(style.rotate) ? Number.parseFloat(style.rotate) : 0
  return new DOMMatrix()
    .translate(originX, originY)
    .translate(lengthOf(x, width), lengthOf(y, height))
    .rotate(turn)
    .scale(scaleX, scaleY)
    .multiply(new DOMMatrix(said(style.transform)))
    .translate(-originX, -originY)
}

/** How far a layer's middle is drawn from where the layer has it; null when it isn't. */
function shiftOf(element: Element, layer: SceneNode): Vector | null {
  const style = element.ownerDocument.defaultView?.getComputedStyle(element)
  if (!style || MOVING.every((name) => style[name] === 'none' || style[name] === '')) return null
  if (style.display === 'inline' && !element.matches(REPLACED)) return null
  const middle = { x: layer.width / 2, y: layer.height / 2 }
  const { x, y, w } = transformOf(style, layer).transformPoint(middle)
  // A layer counts its own turn and flips in already, and a line's turn moves its middle.
  const held = Matrix.mapPoint(getNodeLocalMatrix(layer, { x: 0, y: 0 }), middle)
  const shift = { x: x / w - held.x, y: y / w - held.y }
  if (!Number.isFinite(shift.x) || !Number.isFinite(shift.y)) return null
  // A turn or a scale about the middle leaves rounding only.
  return Math.hypot(shift.x, shift.y) < 0.01 ? null : shift
}

/**
 * How far an artboard shows each layer from its place, for the ones it does. `html` is the code it
 * is drawn from; without any, only what a layer's own CSS says can move it, and asking the browser
 * for those spares going through every layer after each edit. The shapes of a drawing say where
 * they are themselves.
 */
export function readShifts(
  root: Element,
  html: string | undefined,
  layerOf: (id: string) => SceneNode | undefined
): Map<string, Vector> {
  const shifts = new Map<string, Vector>()
  if (html !== undefined && !MAY_MOVE.test(html)) return shifts
  for (const element of root.querySelectorAll(html === undefined ? MOVED_LAYERS : LAYERS)) {
    const layer = layerOf(element.getAttribute(LAYER_ID_ATTR) ?? '')
    if (!layer || ('ownerSVGElement' in element && element.ownerSVGElement)) continue
    if (html === undefined && !MOVING.some((name) => name in layer.style)) continue
    const shift = shiftOf(element, layer)
    if (shift) shifts.set(layer.id, shift)
  }
  return shifts
}
