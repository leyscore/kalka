import type { DesignElement } from '@kalka/dom-css/export'
import type { DerivedTextGlyph, Fill, SceneNode } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'

import { geometryBlobToSVGPath, round } from '#core/io/formats/svg/paths'

/** Glyphs are placed to a thousandth of a pixel, which a curve of small text shows. */
const placed = (value: number) => round(value, 3)

/**
 * A glyph's outline from font units to the layer: at its point of the path, resized, turned with
 * the path, then as large as its font size with the font's y axis, which points up, turned over.
 * The canvas applies the same steps in `applyGlyphEmTransform`, so the text and its saved stroke
 * land in the same place in both.
 */
function glyphTransform(glyph: DerivedTextGlyph): string {
  const { x, y, scaleX = 1, scaleY = 1, rotation = 0, fontSize } = glyph
  const steps = [`translate(${placed(x)} ${placed(y)})`]
  if (scaleX !== 1 || scaleY !== 1) steps.push(`scale(${placed(scaleX)} ${placed(scaleY)})`)
  if (rotation !== 0) steps.push(`rotate(${placed((-rotation * 180) / Math.PI)})`)
  steps.push(`scale(${placed(fontSize)} ${placed(-fontSize)})`)
  return steps.join(' ')
}

/** The first visible solid paint as CSS, or null when nothing solid shows. */
function solidPaint(paints: readonly Fill[] | undefined): string | null {
  const paint = paints?.find(({ visible, type }) => visible && type === 'SOLID')
  return paint ? colorToCSS({ ...paint.color, a: paint.color.a * paint.opacity }) : null
}

/** The fills of the style run a glyph's character is in. */
function runFills({ styleRuns }: SceneNode, { firstCharacter: at }: DerivedTextGlyph) {
  if (at === undefined) return undefined
  return styleRuns.find(({ start, length }) => at >= start && at < start + length)?.style.fills
}

/** A saved outline as an element; none for an empty one, such as a space's. */
function outline(
  { commandsBlob }: Pick<DerivedTextGlyph, 'commandsBlob'>,
  decimals: number,
  attrs: Record<string, string>
): DesignElement[] {
  const d = geometryBlobToSVGPath(commandsBlob, decimals)
  return d ? [{ type: 'element', tagName: 'path', attrs: { d, ...attrs }, children: [] }] : []
}

/**
 * Text set on a path, which CSS cannot lay out, as an SVG of the glyph outlines the file saved
 * along the curve, with its saved stroke outline underneath. Null for any other layer, and for
 * path text whose glyphs were not saved, which then draws as plain text.
 */
export function pathTextElement(node: SceneNode): DesignElement | null {
  const { type, textPathData, derivedTextGlyphs: glyphs } = node
  if (type !== 'TEXT' || textPathData === null || !glyphs?.length) return null
  const stroke = solidPaint(node.strokes)
  const fill = solidPaint(node.fills) ?? 'currentColor'
  const width = placed(node.width)
  const height = placed(node.height)
  return {
    type: 'element',
    tagName: 'svg',
    attrs: {
      xmlns: 'http://www.w3.org/2000/svg',
      width: `${width}`,
      height: `${height}`,
      viewBox: `0 0 ${width} ${height}`,
      'aria-label': node.text,
      role: 'img'
    },
    // The lettering follows its curve past the text box, as it does in Figma.
    inlineStyle: { overflow: 'visible' },
    children: [
      ...(stroke ? node.strokeGeometry.flatMap((area) => outline(area, 2, { fill: stroke })) : []),
      // A glyph is drawn at a unit of one em, so its outline needs more decimals than a pixel's.
      ...glyphs.flatMap((glyph) => {
        const own = solidPaint(runFills(node, glyph))
        return outline(glyph, 4, { fill: own ?? fill, transform: glyphTransform(glyph) })
      })
    ]
  }
}
