import { isEqual } from 'es-toolkit/predicate'

import {
  getNodeLocalMatrix,
  localTransformFromWorld,
  slantOf,
  type CharacterStyleOverride,
  type SceneNode,
  type StyleRun
} from '@kalka/scene-graph'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'

import { estimateTextSize, getTextMeasurer } from '#core/layout/text-measurement'
import { weightToStyle } from '#core/text/font/style'
import type {
  SVGVectorizeResult,
  VectorizedTextPiece,
  VectorizedTextRun as Run
} from '#core/vector/vectorize/svg/to-vectors'
import { turnOf } from '#core/vector/vectorize/svg/transform'

/** By `text-anchor`: how the layer aligns, and how much of its width sits left of `x`. */
const ANCHORS = {
  start: { align: 'LEFT', before: 0 },
  middle: { align: 'CENTER', before: 0.5 },
  end: { align: 'RIGHT', before: 1 }
} as const

/** The family a run is drawn in. Figma imports SVG text in a font it does not know as Inter. */
const familyOf = (run: Run) => run.fontFamily ?? 'Inter'

/** A run's style, `scale` times the size the SVG gives it. */
function styleOf(run: Run, scale: number) {
  const { fontWeight, italic, textDecoration, fills } = run
  return {
    fontFamily: familyOf(run),
    fontSize: run.fontSize * scale,
    fontWeight,
    italic,
    letterSpacing: run.letterSpacing * scale,
    textDecoration,
    fills
  } satisfies CharacterStyleOverride
}

type RunStyle = ReturnType<typeof styleOf>

/** What `style` sets differently from `base`. */
function difference(style: RunStyle, base: RunStyle): CharacterStyleOverride {
  const changed: Array<[string, unknown]> = []
  for (const [field, value] of Object.entries(style)) {
    if (!isEqual(value, base[field as keyof RunStyle])) changed.push([field, value])
  }
  return Object.fromEntries(changed)
}

/** The characters of a text in one string, its first run's style, and what later runs change. */
function joinRuns(runs: readonly Run[], scale: number) {
  const base = styleOf(runs[0], scale)
  const styleRuns: StyleRun[] = []
  let text = ''
  for (const run of runs) {
    const style = difference(styleOf(run, scale), base)
    if (Object.keys(style).length > 0) {
      styleRuns.push({ start: text.length, length: run.text.length, style })
    }
    text += run.text
  }
  return { text, base, styleRuns }
}

/**
 * The fields of a text layer for a piece of SVG text, and how to place it. SVG gives a point on the
 * writing line, and `text-anchor` says which end of the text is there. The width is only known once
 * the layer exists.
 */
export function placedText(piece: VectorizedTextPiece, matrix: Mat3) {
  // The layer takes the drawing's scale as its font size, so its own transform has none.
  const scale = Math.hypot(matrix[0], matrix[3]) || 1
  const { text, base, styleRuns } = joinRuns(piece.runs, scale)
  const { align, before } = ANCHORS[piece.anchor]
  const layout = {
    ...base,
    text,
    styleRuns,
    textAlignHorizontal: align,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    lineHeight: null,
    width: 0
  } satisfies Partial<SceneNode>

  /** What skews the words, which a layer cannot be; null for words that are only turned. */
  function slantIn(layer: SceneNode, world: Mat3): SceneNode['slant'] {
    const undo = Matrix.invert(getNodeLocalMatrix(layer))
    if (piece.element === undefined || !undo || turnOf(matrix) !== null) return null
    const { width, height } = layer
    return slantOf(Matrix.multiply(undo, world, Matrix.scaled(width, height)), layer)
  }

  function place(layer: SceneNode): Partial<SceneNode> {
    const size = getTextMeasurer()?.(layer) ?? estimateTextSize(layer)
    const left = piece.x - (size.width / scale) * before
    const top = piece.y - piece.runs[0].fontSize
    const unscaled = Matrix.scaled(1 / scale, 1 / scale)
    const world = Matrix.multiply(matrix, Matrix.translated(left, top), unscaled)
    const { width, height } = size
    const box = { width, height }
    const turned = localTransformFromWorld({ ...layer, ...box }, world, Matrix.identity())
    const placed = turned && { ...turned, slant: slantIn({ ...layer, ...box, ...turned }, world) }
    if (!placed || !piece.runs.some((run) => run.gradient)) return { ...box, ...placed }
    const runs = piece.runs.map((run) => {
      const gradient = run.gradient?.({ ...box, ...placed })
      return gradient ? { ...run, fills: [gradient] } : run
    })
    const painted = joinRuns(runs, scale)
    return { ...box, ...placed, fills: painted.base.fills, styleRuns: painted.styleRuns }
  }

  return { layout, place }
}

export interface ImportFont {
  family: string
  style: string
  characters: string
}

/** The fonts to have before the import, or its texts would be measured with others. */
export function svgImportFonts({ texts }: Pick<SVGVectorizeResult, 'texts'>): ImportFont[] {
  const fonts = new Map<string, ImportFont>()
  for (const { pieces } of texts) {
    for (const run of pieces.flatMap((piece) => piece.runs)) {
      const family = familyOf(run)
      const style = weightToStyle(run.fontWeight, run.italic)
      const key = JSON.stringify([family, style])
      const font = fonts.get(key)
      if (font) font.characters += run.text
      else fonts.set(key, { family, style, characters: run.text })
    }
  }
  return [...fonts.values()]
}
