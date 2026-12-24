import type { SceneNode } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { weightToStyle } from '#core/text/fonts'
import { measureTextWithOpenType } from '#core/text/opentype'

/** The size a text takes, wrapped at `maxWidth` when it is given; null when it cannot tell. */
export type TextMeasurer = (node: SceneNode, maxWidth?: number) => Size | null

/** What layout measures text with, and those to go back to, the latest last. */
let current: TextMeasurer | null = null
let installed: ReadonlyArray<{ measure: TextMeasurer }> = []

export function getTextMeasurer(): TextMeasurer | null {
  return current
}

export function setTextMeasurer(measurer: TextMeasurer | null): void {
  current = measurer
}

/**
 * Measures text with `measure` until the returned function takes it back. The latest one still
 * installed then follows, so closing one editor neither leaves layout with its destroyed
 * renderer nor keeps that editor alive.
 */
export function installTextMeasurer(measure: TextMeasurer): () => void {
  const entry = { measure }
  installed = [...installed, entry]
  current = measure
  return () => {
    installed = installed.filter((other) => other !== entry)
    if (current === measure) current = installed.at(-1)?.measure ?? null
  }
}

/**
 * Measures text with `measurer` while `layOut` runs. It must be synchronous: everything shares
 * the measurer, so one kept through an await would measure other documents' layouts.
 */
export function withTextMeasurer<T>(measurer: TextMeasurer, layOut: () => T): T {
  const outer = current
  current = measurer
  try {
    return layOut()
  } finally {
    current = outer
  }
}

// --- Without a renderer ---

/** A glyph's usual width and a line's usual height, as parts of the font size. */
const USUAL = { glyph: 0.6, line: 1.4 }

/** Wraps a line of `length` pixels as if it could break anywhere. */
function wrapped(length: number, lineHeight: number, maxWidth = 0): Size {
  const lines = maxWidth > 0 ? Math.max(1, Math.ceil(length / maxWidth)) : 1
  if (lines === 1) return { width: length, height: lineHeight }
  return { width: maxWidth, height: Math.ceil(lines * lineHeight) }
}

/** A text's size from its font's metrics, or from its length when the font is not loaded. */
export function estimateTextSize(node: SceneNode, maxWidth?: number): Size {
  const { text } = node
  const size = node.fontSize || 14
  const lineHeight = node.lineHeight && node.lineHeight > 0 ? node.lineHeight : undefined
  const style = weightToStyle(node.fontWeight || 400, node.italic)
  const face = { family: node.fontFamily || 'Inter', style, size }
  return (
    measureTextWithOpenType(text, face, { maxWidth, lineHeight }) ??
    wrapped(
      Math.ceil(text.length * size * USUAL.glyph),
      lineHeight ?? Math.ceil(size * USUAL.line),
      maxWidth
    )
  )
}
