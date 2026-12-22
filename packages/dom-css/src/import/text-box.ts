import type { SceneNode } from '@kalka/scene-graph'
import { mergedStyle, pickStyle } from '@kalka/scene-graph/css-model'

import type { DesignElement, DesignNode, LayoutBox } from '../types'

type TextMetrics = Readonly<Pick<SceneNode, 'lineHeight' | 'fontSize'>>

/** Whether a height holds a single line of a layer's text, with room for metrics to differ. */
export function isOneLine({ lineHeight, fontSize }: TextMetrics, height: number): boolean {
  return height < (lineHeight ?? fontSize * 1.3) * 1.5
}

/**
 * A measured width with room to spare: other metrics for the same font, or a fraction of a pixel
 * rounded off, must not push the last word of a line onto the next.
 */
export const roomyWidth = (width: number) => Math.ceil(width) + 1

/**
 * Sizes text that auto layout places by what was measured. One line hugs its words. Several keep
 * the width they wrapped at, and so does a line whose words are not at the start of a wider box.
 */
export function sizeFlowText(
  node: SceneNode,
  box: LayoutBox,
  { words, aligned = false }: { words?: LayoutBox; aligned?: boolean } = {}
): void {
  const keepsBox = aligned && words !== undefined && box.width > words.width + 2
  node.height = box.height
  node.width = keepsBox ? box.width : roomyWidth(box.width)
  node.textAutoResize = !keepsBox && isOneLine(node, box.height) ? 'WIDTH_AND_HEIGHT' : 'HEIGHT'
}

/**
 * Measured words as the text layer draws them: a line height looser than the font's own leaves
 * room over and under the glyphs, which the measure does not count and the layer does.
 */
export function lineBoxes({ lineHeight }: TextMetrics, words: LayoutBox): LayoutBox {
  if (!lineHeight) return words
  // A last line shorter than its line height is still one; glyphs a little taller are not two.
  const lines = Math.ceil(words.height / lineHeight - 0.1)
  const leading = Math.max(0, lines * lineHeight - words.height)
  return { ...words, y: words.y - leading / 2, height: words.height + leading }
}

/** A text element's box; an inline one's is only as tall as its glyphs, as its words' is. */
export function textElementBox(node: TextMetrics, element: DesignElement): LayoutBox | undefined {
  const box = element.layoutBox
  const inline = pickStyle(mergedStyle(element), 'display') === 'inline'
  return box && inline ? lineBoxes(node, box) : box
}

function* measuredTexts(nodes: readonly DesignNode[]): Generator<LayoutBox> {
  for (const node of nodes) {
    if (node.type === 'element') yield* measuredTexts(node.children)
    else if (node.layoutBox && node.text.trim() !== '') yield node.layoutBox
  }
}

/** Where the words in an element are, or nothing when no browser has measured them. */
export function textBounds(element: DesignElement): LayoutBox | undefined {
  const boxes = [...measuredTexts(element.children)]
  if (boxes.length === 0) return undefined
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  const right = Math.max(...boxes.map((box) => box.x + box.width))
  const bottom = Math.max(...boxes.map((box) => box.y + box.height))
  return { x, y, width: right - x, height: bottom - y }
}
