import type { Canvas, CanvasKit, Paint, Path } from 'canvaskit-wasm'

import type { SceneNode, StyleRun } from '@kalka/scene-graph'

import { skiaColor } from '#core/canvas/paint/brushes'

/** The underline of part of a line of text, in the layer's own coordinates. */
interface Underline {
  from: number
  to: number
  style: SceneNode['textDecorationStyle']
  thickness: number
  offset: number
  fills: SceneNode['fills']
}

type Span = Pick<Underline, 'from' | 'to'>

/** How far under the baseline a plain underline starts, and what it leaves free at the end. */
const PLAIN_GAP = 2.75
const PLAIN_END_GAP = 0.75

const DECORATION_KEYS = [
  'textDecoration',
  'textDecorationFills',
  'textDecorationStyle',
  'textDecorationThickness',
  'textUnderlineOffset'
] as const satisfies readonly (keyof StyleRun['style'])[]

/** Where the glyphs start and end, or null when one of them does not know its own width. */
function glyphSpan({ derivedTextGlyphs }: SceneNode): Span | null {
  if (!derivedTextGlyphs?.length) return null
  let [from, to] = [Infinity, -Infinity]
  for (const { x, advance, scaleX = 1 } of derivedTextGlyphs) {
    if (advance === undefined) return null
    from = Math.min(from, x)
    to = Math.max(to, x + advance * scaleX)
  }
  return { from, to }
}

/** Where a character starts; without its glyph, characters are taken to be equally wide. */
function characterX(node: SceneNode, index: number): number {
  const glyph = node.derivedTextGlyphs?.[index]
  if (glyph) return glyph.x
  const count = node.text.length
  if (index >= count) return glyphSpan(node)?.to ?? node.width
  return (node.width * index) / count
}

/** Leaves out of `line` the parts that runs underline their own way, or not at all. */
function without(line: Underline, spans: Span[]): Underline[] {
  const parts: Underline[] = []
  let { from } = line
  for (const span of spans.toSorted((a, b) => a.from - b.from)) {
    if (span.from > from) parts.push({ ...line, from, to: span.from })
    from = Math.max(from, span.to)
  }
  if (from < line.to) parts.push({ ...line, from })
  return parts
}

function underlines(node: SceneNode): Underline[] {
  const own = node.styleRuns
    .filter(({ style }) => DECORATION_KEYS.some((key) => style[key] !== undefined))
    .map(({ start, length, style }) => ({
      shown: (style.textDecoration ?? node.textDecoration) === 'UNDERLINE',
      line: {
        from: characterX(node, start),
        to: characterX(node, start + length),
        style: style.textDecorationStyle ?? node.textDecorationStyle,
        thickness: style.textDecorationThickness ?? node.textDecorationThickness ?? 1,
        offset: style.textUnderlineOffset ?? node.textUnderlineOffset ?? 0,
        fills: style.textDecorationFills ?? node.textDecorationFills
      }
    }))
  const ownLines = own.filter(({ shown }) => shown).map(({ line }) => line)
  if (node.textDecoration !== 'UNDERLINE') return ownLines
  const whole: Underline = {
    ...(glyphSpan(node) ?? { from: 0, to: Math.max(0, node.width - PLAIN_END_GAP) }),
    style: node.textDecorationStyle,
    thickness: node.textDecorationThickness ?? 1,
    offset: node.textUnderlineOffset ?? 0,
    fills: node.textDecorationFills
  }
  const ownSpans = own.map(({ line }) => line)
  return [...without(whole, ownSpans), ...ownLines]
}

/** Where a line goes under the baseline: styled and colored ones sit by the font's size. */
function underlineY({ fontSize }: SceneNode, line: Underline, baseline: number): number {
  const plain = line.style === 'SOLID' && line.fills.length === 0
  const drop = plain ? PLAIN_GAP : fontSize / 2 - line.thickness / 4
  return baseline + drop + line.offset
}

/** An underline's own color, or else whatever the text is drawn with, its shader included. */
function underlinePaint(ck: CanvasKit, { fills }: Underline, textPaint: Paint): Paint {
  const paint = textPaint.copy()
  paint.setBlendMode(ck.BlendMode.SrcOver)
  const solid = fills.find(({ visible, type }) => visible && type === 'SOLID')
  if (solid) {
    paint.setShader(null)
    paint.setColor(skiaColor(ck, solid.color, solid.color.a * solid.opacity))
  }
  return paint
}

const DOT = 1

function drawDots(canvas: Canvas, { from, to, thickness }: Underline, y: number, paint: Paint) {
  const top = y - thickness / 3
  for (let x = from; x <= to; x += 2 * DOT)
    canvas.drawRect4f(x, top, x + DOT, top + thickness, paint)
}

function wave(ck: CanvasKit, { from, to, thickness }: Underline, y: number): Path {
  const height = Math.max(0.5, thickness / 2)
  const length = Math.max(6, thickness * 5)
  const path = new ck.PathBuilder().moveTo(from, y)
  for (let x = from; x <= to; x += 2)
    path.lineTo(x, y + Math.sin(((x - from) / length) * Math.PI * 2) * height)
  return path.lineTo(to, y).detachAndDelete()
}

/** Underlines saved glyphs, which come without their text's decorations. */
export function drawSavedDecorations(
  ck: CanvasKit,
  canvas: Canvas,
  node: SceneNode,
  baseline: number,
  textPaint: Paint
): void {
  for (const line of underlines(node)) {
    const y = underlineY(node, line, baseline)
    const paint = underlinePaint(ck, line, textPaint)
    if (line.style === 'SOLID') {
      canvas.drawRect4f(line.from, y, line.to, y + line.thickness, paint)
    } else if (line.style === 'DOTTED') {
      drawDots(canvas, line, y, paint)
    } else {
      paint.setStyle(ck.PaintStyle.Stroke)
      paint.setStrokeWidth(line.thickness)
      const path = wave(ck, line, y)
      canvas.drawPath(path, paint)
      path.delete()
    }
    paint.delete()
  }
}
