import { sortBy } from 'es-toolkit/array'
import { omitBy } from 'es-toolkit/object'
import { isNil } from 'es-toolkit/predicate'
import type PptxGenJS from 'pptxgenjs'

import type { CharacterStyleOverride, SceneNode } from '@kalka/scene-graph'

import { BLACK } from '#core/constants'

import type { PlacedLayer } from './placement'
import {
  casedText,
  firstVisibleFill,
  HORIZONTAL_ALIGN,
  mapShadow,
  round2,
  solid,
  VERTICAL_ALIGN
} from './style'

/** Weights from semibold up are bold in PowerPoint, which has no others. */
const BOLD = 600

interface StyledText {
  text: string
  style: CharacterStyleOverride
}

/** A text cut where its style changes; characters no run covers keep the layer's own style. */
function styledPieces(node: SceneNode): StyledText[] {
  const text = casedText(node)
  const pieces: StyledText[] = []
  let done = 0
  const take = (end: number, style: CharacterStyleOverride) => {
    if (end <= done) return
    pieces.push({ text: text.slice(done, end), style })
    done = end
  }
  for (const { start, length, style } of sortBy(node.styleRuns, ['start'])) {
    take(start, {})
    take(Math.min(start + length, text.length), style)
  }
  take(text.length, {})
  return pieces.length > 0 ? pieces : [{ text, style: {} }]
}

function textRun(
  { area, node }: PlacedLayer,
  opacity: number,
  { text, style }: StyledText
): PptxGenJS.TextProps {
  const { fontFamily, fontSize, fontWeight, italic, letterSpacing, textDecoration } = {
    ...node,
    ...omitBy(style, isNil)
  }
  const own = style.fills?.find(({ visible, type }) => visible && type === 'SOLID')
  const fill = own ?? firstVisibleFill(node)
  const paint = solid(fill?.color ?? BLACK, opacity * (fill?.opacity ?? 1))
  return {
    text,
    options: {
      fontFace: fontFamily,
      fontSize: round2(area.points(fontSize)),
      bold: fontWeight >= BOLD,
      italic,
      ...paint,
      charSpacing: letterSpacing ? round2(area.points(letterSpacing)) : undefined,
      underline: textDecoration === 'UNDERLINE' ? { style: 'sng' } : undefined,
      strike: textDecoration === 'STRIKETHROUGH' ? 'sngStrike' : undefined
    }
  }
}

/** A text box whose runs keep their own styles, so it stays editable; null for an empty text. */
export function textBox(layer: PlacedLayer, opacity: number) {
  const { area, node } = layer
  if (!node.text) return null
  const isOneLine = node.maxLines === 1 || node.textAutoResize === 'WIDTH_AND_HEIGHT'
  const options: PptxGenJS.TextPropsOptions = {
    ...layer.box(),
    align: HORIZONTAL_ALIGN[node.textAlignHorizontal],
    valign: VERTICAL_ALIGN[node.textAlignVertical],
    margin: 0,
    wrap: !isOneLine,
    // Type drawn wider than it was here shrinks to its box rather than leaving it.
    fit: 'shrink',
    lineSpacing: node.lineHeight === null ? undefined : area.points(node.lineHeight),
    shadow: mapShadow(node, opacity)
  }
  return { runs: styledPieces(node).map((piece) => textRun(layer, opacity, piece)), options }
}
