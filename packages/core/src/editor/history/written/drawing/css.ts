import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

/** What a style places an element with, over its `transform` attribute. */
export const PLACING = [
  'transform',
  'translate',
  'rotate',
  'scale',
  'transform-origin',
  'transform-box'
] as const

/** Reads one of {@link PLACING}, as the element's style says it. */
export type SaidPlace = (name: (typeof PLACING)[number]) => string | undefined

const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i
const PIXELS: Readonly<Record<string, number>> = {
  px: 1,
  rem: 16,
  pt: 4 / 3,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4
}
const RADIANS: Readonly<Record<string, number>> = {
  deg: Math.PI / 180,
  grad: Math.PI / 200,
  rad: 1,
  turn: 2 * Math.PI
}

/** A length in pixels, a percentage being a share of `whole`; not a number for any other text. */
function lengthIn(text: string, whole: number): number {
  const number = NUMBER.exec(text)?.[0]
  if (number === undefined) return Number.NaN
  const unit = text.slice(number.length).toLowerCase()
  if (unit === '%') return (Number(number) / 100) * whole
  return unit === '' ? Number(number) : Number(number) * (PIXELS[unit] ?? Number.NaN)
}

function angleIn(text: string): number {
  const number = NUMBER.exec(text)?.[0]
  if (number === undefined) return Number.NaN
  const unit = text.slice(number.length).toLowerCase()
  return Number(number) * (unit === '' ? RADIANS.deg : (RADIANS[unit] ?? Number.NaN))
}

function shareIn(text: string): number {
  return text.endsWith('%') ? Number(text.slice(0, -1)) / 100 : Number(text)
}

type Place = (values: string[], box: Rect) => Mat3

const skewed = (x: number, y: number): Mat3 => [1, Math.tan(x), 0, Math.tan(y), 1, 0, 0, 0, 1]

const FUNCTIONS: Readonly<Record<string, Place>> = {
  matrix(values) {
    const [xx, xy, yx, yy, x, y] = values.map(Number)
    return [xx, yx, x, xy, yy, y, 0, 0, 1]
  },
  translate: ([x, y = '0'], { width, height }) =>
    Matrix.translated(lengthIn(x, width), lengthIn(y, height)),
  translatex: ([x], { width }) => Matrix.translated(lengthIn(x, width), 0),
  translatey: ([y], { height }) => Matrix.translated(0, lengthIn(y, height)),
  rotate: ([angle]) => Matrix.rotated(angleIn(angle)),
  rotatez: ([angle]) => Matrix.rotated(angleIn(angle)),
  scale: ([x, y = x]) => Matrix.scaled(shareIn(x), shareIn(y)),
  scalex: ([x]) => Matrix.scaled(shareIn(x), 1),
  scaley: ([y]) => Matrix.scaled(1, shareIn(y)),
  skew: ([x, y = '0']) => skewed(angleIn(x), angleIn(y)),
  skewx: ([x]) => skewed(angleIn(x), 0),
  skewy: ([y]) => skewed(0, angleIn(y))
}

const isKnown = (matrix: Mat3) => matrix.every(Number.isFinite)

/** What a list such as `translate(10px, 5px) rotate(30deg)` does; null for one it cannot tell. */
function listMatrix(text: string, box: Rect): Mat3 | null {
  let matrix = Matrix.identity()
  const rest = text.replaceAll(/([a-z]+)\(([^()]*)\)/gi, (_, name: string, values: string) => {
    const place = Object.hasOwn(FUNCTIONS, name.toLowerCase())
      ? FUNCTIONS[name.toLowerCase()]
      : undefined
    const step = place?.(values.trim().split(/\s*,\s*|\s+/), box) ?? [Number.NaN]
    matrix = isKnown(step) ? Matrix.multiply(matrix, step) : step
    return ''
  })
  return rest.trim() === '' && isKnown(matrix) ? matrix : null
}

/** What `translate`, `rotate` or `scale` does by itself, as a function of the same name does. */
function alone(name: 'translate' | 'rotate' | 'scale', said: string | undefined, box: Rect) {
  if (!said || said === 'none') return Matrix.identity()
  return listMatrix(`${name}(${said.trim().split(/\s+/).join(',')})`, box)
}

const SIDES: Readonly<Record<string, string>> = {
  left: '0%',
  top: '0%',
  right: '100%',
  bottom: '100%'
}

/** The point a `transform-origin` names in a box; null for one it cannot tell. */
export function originIn(said: string | undefined, box: Rect): Vector | null {
  const words = (said ?? '0 0').trim().toLowerCase().split(/\s+/)
  const isSwapped = ['top', 'bottom'].includes(words[0]) || ['left', 'right'].includes(words[1])
  const [across = 'center', down = 'center'] = isSwapped ? [words[1], words[0]] : words
  const along = (word: string, start: number, whole: number) =>
    start + lengthIn(word === 'center' ? '50%' : (SIDES[word] ?? word), whole)
  const point = { x: along(across, box.x, box.width), y: along(down, box.y, box.height) }
  return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null
}

/** How a style moves an element with `translate`, which nothing else it says turns or resizes. */
export function translationIn(said: string | undefined, box: Rect): Vector {
  const [, , x, , , y] = alone('translate', said, box) ?? Matrix.identity()
  return { x, y }
}

/** Whether a style moves, turns or resizes an element. */
export const isPlacedBy = (say: SaidPlace): boolean =>
  (['transform', 'translate', 'rotate', 'scale'] as const).some((name) => {
    const said = say(name)
    return said !== undefined && said !== 'none'
  })

/**
 * What the style of an element does in its parent's coordinates, over the `written` matrix of its
 * attribute, about `origin`; null where it cannot be told. Shares are of `box`.
 */
export function placedByStyle(
  say: SaidPlace,
  written: Mat3,
  { x, y }: Vector,
  box: Rect
): Mat3 | null {
  const said = say('transform')
  const steps = [
    alone('translate', say('translate'), box),
    Matrix.translated(x, y),
    alone('rotate', say('rotate'), box),
    alone('scale', say('scale'), box),
    said === undefined ? written : listMatrix(said === 'none' ? '' : said, box),
    Matrix.translated(-x, -y)
  ]
  const known = steps.filter((step) => step !== null)
  return known.length === steps.length ? Matrix.multiply(...known) : null
}
