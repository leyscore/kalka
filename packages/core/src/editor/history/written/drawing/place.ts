import { compact } from 'es-toolkit'
import svgpath from 'svgpath'

import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { DrawingCode } from './code'
import type { DrawingTarget } from './paint'
import { fixedPaints, resizePaints } from './servers'

const ALMOST = 1e-4

/** Whether two matrices put a drawing in the same place, to less than a hundredth of a pixel. */
export function isSamePlace(one: Mat3, other: Mat3): boolean {
  return one.every((value, at) => Math.abs(value - other[at]) < (at % 3 === 2 ? 0.01 : ALMOST))
}

const near = (value: number, to = 0) => Math.abs(value - to) < ALMOST
const isTranslation = ([xx, yx, , xy, yy]: Mat3) =>
  near(xx, 1) && near(yy, 1) && near(yx) && near(xy)
/** Turns and moves, and leaves sizes as they are. */
const isRigid = ([xx, yx, , xy, yy]: Mat3) =>
  near(xx, yy) && near(yx, -xy) && near(Math.hypot(xx, xy), 1)
/** Moves and resizes along the axes, without a mirror. */
const isUpright = ([xx, yx, , xy, yy]: Mat3) => near(yx) && near(xy) && xx > 0 && yy > 0

const TRANSLATE = /^\s*translate\(\s*([-\d.e]+)(?:[\s,]+([-\d.e]+))?\s*\)\s*/i
const ROTATE = /^rotate\(\s*([-\d.e]+)(?:[\s,]+([-\d.e]+)[\s,]+([-\d.e]+))?\s*\)\s*$/i

/** The point a turn leaves where it is. */
function fixedPoint([xx, yx, x, xy, yy, y]: Mat3): Vector {
  const determinant = (1 - xx) * (1 - yy) - yx * xy
  return {
    x: ((1 - yy) * x + yx * y) / determinant,
    y: (xy * x + (1 - xx) * y) / determinant
  }
}

/** Writes the `transform` that gives an element the matrix `to`, near to how `was` said it. */
function transformText(code: DrawingCode, was: string, from: Mat3, to: Mat3): string | null {
  const number = (value: number) => String(code.round(value))
  const pair = (x: number, y: number) =>
    number(y) === '0' ? number(x) : `${number(x)} ${number(y)}`
  const translate = (x: number, y: number) => (near(x) && near(y) ? '' : `translate(${pair(x, y)})`)
  if (isTranslation(to)) return translate(to[2], to[5]) || null

  const moved = TRANSLATE.exec(was)
  const rest = moved ? was.slice(moved[0].length) : was.trim()
  const change = Matrix.multiply(to, Matrix.invert(from) ?? Matrix.identity())
  if (isTranslation(change) && rest) {
    const [x, y] = moved ? [Number(moved[1]), Number(moved[2] ?? 0)] : [0, 0]
    return compact([translate(x + change[2], y + change[5]), rest]).join(' ')
  }
  if (isRigid(to)) {
    const degrees = (Math.atan2(to[3], to[0]) * 180) / Math.PI
    const turned = ROTATE.exec(rest)
    const center = turned
      ? { x: Number(turned[2] ?? 0), y: Number(turned[3] ?? 0) }
      : fixedPoint(isTranslation(from) ? change : to)
    const lands = Matrix.mapPoint(to, center)
    const about = near(center.x) && near(center.y) ? '' : ` ${number(center.x)} ${number(center.y)}`
    const angle = String(Math.round(degrees * 100) / 100)
    const move = translate(lands.x - center.x, lands.y - center.y)
    return compact([move, `rotate(${angle}${about})`]).join(' ')
  }
  const [xx, yx, x, xy, yy, y] = to
  const exact = (value: number) => String(Math.round(value * 1e5) / 1e5)
  return `matrix(${[xx, xy, yx, yy].map(exact).join(' ')} ${number(x)} ${number(y)})`
}

const BOXES: ReadonlySet<string> = new Set(['rect', 'image', 'foreignObject', 'use'])

/** Whether each stretch of a `<text>` starts where the one before it ends. */
const isOneRun = (code: DrawingCode, id: number): boolean =>
  code
    .children(id)
    .every(
      (child) =>
        !['x', 'y', 'dy', 'dx'].some((name) => code.attribute(child.id, name)) &&
        isOneRun(code, child.id)
    )

/** Changes the numbers an attribute holds, one missing being 0; false for lengths in units. */
function change(
  code: DrawingCode,
  id: number,
  changes: Readonly<Record<string, (value: number) => number>>
): boolean {
  const names = Object.keys(changes)
  const plain = names.every((name) => {
    const text = code.attribute(id, name)?.trim()
    return !text || /^-?[\d.]+(?:e[-+]?\d+)?(?:px)?$/i.test(text)
  })
  // What a style sheet says of a shape wins over its attributes.
  if (!plain || names.some((name) => code.inline(id).has(name))) return false
  for (const name of names) {
    const was = code.numbers(id, name)[0] ?? 0
    const now = changes[name](was)
    if (code.round(now) !== code.round(was)) code.write(id, name, now)
  }
  return true
}

/** Path data with a matrix applied to it. */
function mapPath(code: DrawingCode, data: string, [xx, yx, x, xy, yy, y]: Mat3): string {
  const path = svgpath(data).matrix([xx, xy, yx, yy, x, y])
  return path
    .iterate((segment) => {
      for (let at = 1; at < segment.length; at++)
        if (typeof segment[at] === 'number') segment[at] = code.round(Number(segment[at]))
    })
    .toString()
}

/**
 * Applies `local`, a move and resize in an element's own coordinates, to the numbers that draw
 * it. False, changing nothing, for one that they cannot say.
 */
function reshape(code: DrawingCode, id: number, local: Mat3): boolean {
  const tag = code.tag(id) ?? ''
  const [xx, , x, , yy, y] = local
  const left = (value: number) => value * xx + x
  const top = (value: number) => value * yy + y
  const wide = (value: number) => value * xx
  const tall = (value: number) => value * yy
  const moves = isTranslation(local)
  if (BOXES.has(tag)) {
    if (moves) return change(code, id, { x: left, y: top })
    if (tag === 'use') return false
    return change(code, id, { x: left, y: top, width: wide, height: tall })
  }
  switch (tag) {
    case 'circle':
      if (!near(xx, yy)) return false
      return change(code, id, { cx: left, cy: top, ...(!moves && { r: wide }) })
    case 'ellipse':
      return change(code, id, { cx: left, cy: top, ...(!moves && { rx: wide, ry: tall }) })
    case 'line':
      return change(code, id, { x1: left, y1: top, x2: left, y2: top })
    case 'text':
      if (!moves || !isOneRun(code, id)) return false
      if ([code.numbers(id, 'x'), code.numbers(id, 'y')].some(({ length }) => length > 1))
        return false
      return change(code, id, { x: left, y: top })
    case 'polygon':
    case 'polyline': {
      const points = Matrix.mapPoints(local, code.numbers(id, 'points')).map((value) =>
        code.round(value)
      )
      const pairs = points.flatMap((value, at) =>
        at % 2 === 0 ? [`${value},${points[at + 1]}`] : []
      )
      code.write(id, 'points', pairs.join(' '))
      return true
    }
    case 'path': {
      const data = code.attribute(id, 'd')
      if (moves || !data) return false
      code.write(id, 'd', mapPath(code, data, local))
      return true
    }
    default:
      return false
  }
}

/**
 * Writes in the style of an element, which wins over its `transform` attribute, what takes it from
 * the matrix it has to another.
 */
function writeStyledPlace(code: DrawingCode, id: number, from: Mat3, to: Mat3): void {
  const undo = Matrix.invert(from)
  if (!undo) return
  const change = Matrix.multiply(to, undo)
  const origin = code.origin(id)
  const say = code.saidPlace(id)
  const move = (x: number, y: number) => {
    const [left, top] = [code.round(x), code.round(y)]
    if (left !== 0 || top !== 0) code.style(id, 'translate', `${left}px ${top}px`)
    else if (say('translate') !== undefined) code.style(id, 'translate', 'none')
  }
  if (isTranslation(change) || !origin) {
    const { x, y } = code.translation(id)
    move(x + change[2], y + change[5])
    return
  }
  const [xx, yx, x, xy, yy, y] = to
  const exact = (value: number) => Math.round(value * 1e5) / 1e5
  const degrees = Math.round(((Math.atan2(xy, xx) * 180) / Math.PI) * 100) / 100
  const turned = isRigid(to)
    ? Matrix.rotated((degrees * Math.PI) / 180)
    : [exact(xx), exact(yx), 0, exact(xy), exact(yy), 0, 0, 0, 1]
  const [a, c, , b, d] = turned
  code.style(
    id,
    'transform',
    isRigid(to) ? `rotate(${degrees}deg)` : `matrix(${a}, ${b}, ${c}, ${d}, 0, 0)`
  )
  for (const name of ['rotate', 'scale'] as const)
    if (say(name) !== undefined) code.style(id, name, 'none')
  if (code.attribute(id, 'transform') !== undefined) code.write(id, 'transform', null)
  const lands = Matrix.mapPoint(turned, origin)
  move(x - origin.x + lands.x, y - origin.y + lands.y)
}

/** Writes an element so that its own coordinates land where `to` puts them in its parent's. */
export function writePlace(target: DrawingTarget, id: number, to: Mat3): void {
  const { code } = target
  const from = code.ownMatrix(id)
  if (isSamePlace(from, to)) return
  const undo = Matrix.invert(from)
  if (!undo) return
  const isMove = isTranslation(Matrix.multiply(to, undo))
  const isStyled = code.isPlacedByStyle(id)
  if (isStyled && isMove) {
    writeStyledPlace(code, id, from, to)
    return
  }
  const local = Matrix.multiply(undo, to)
  const isTurned = !isTranslation(from) && isTranslation(local)
  // A shape turned about its middle moves with it, so its own numbers stay as they are.
  // Clips and masks go where the `transform` of what they cut takes it, and not with its numbers.
  const isCut = ['clip-path', 'mask'].some((name) => code.says(id, name))
  // So does a paint that stays where it is in the coordinates of the shape.
  const fixed = fixedPaints(target, id)
  const isHeld = isCut || (fixed.length > 0 && isTranslation(local))
  if (!isTurned && !isHeld && isUpright(local) && reshape(code, id, local)) {
    resizePaints(target, id, fixed, local)
    // One turned about its own middle has that somewhere else now.
    const now = code.ownMatrix(id)
    if (!isSamePlace(now, from)) writeStyledPlace(code, id, now, from)
    return
  }
  const origin = code.origin(id)
  const isAboutCorner = origin !== null && near(origin.x) && near(origin.y)
  if (isStyled || (!isMove && !isAboutCorner)) {
    writeStyledPlace(code, id, from, to)
    return
  }
  const was = code.attribute(id, 'transform') ?? ''
  code.write(id, 'transform', transformText(code, was, from, to))
}
