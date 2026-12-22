import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { DerivedTextGlyph } from '@kalka/scene-graph'

type TextLayout = NonNullable<NodeChange['derivedTextData']>
type LaidOutGlyph = NonNullable<TextLayout['glyphs']>[number]

/**
 * Whether the layout is only a stand-in: Kalka once wrote text it had no glyphs for on a single
 * line, whatever the width of its layer (#914). Those files tell themselves by an offset more
 * than the text has characters, where Figma and Kalka since write one for each.
 */
function isStandIn(layout: TextLayout, characters: string): boolean {
  const { baselines = [], glyphs = [], logicalIndexToCharacterOffsetMap: offsets = [] } = layout
  if (baselines.length !== 1 || offsets.length !== characters.length + 1) return false
  const [line] = baselines
  return !glyphs.some(({ rotation, position }) => rotation || position.y !== line.position.y)
}

function sceneGlyph(glyph: LaidOutGlyph, commandsBlob: Uint8Array): DerivedTextGlyph {
  const { position, fontSize, firstCharacter, rotation } = glyph
  // In ems in the file. Without one, a line under the text spans the layer instead.
  const advance = glyph.advance * fontSize
  return {
    commandsBlob,
    x: position.x,
    y: position.y,
    fontSize,
    firstCharacter,
    // In radians: what turns each letter of text on a path.
    rotation,
    advance: Number.isFinite(advance) ? advance : undefined
  }
}

/**
 * The glyphs a file laid a text out in, with their outlines. None at all when an outline is
 * missing, as the text would be drawn with gaps, or when the text never was laid out.
 */
export function convertFigmaDerivedTextGlyphs(
  layout: NodeChange['derivedTextData'],
  blobs: Uint8Array[],
  characters: string
): DerivedTextGlyph[] {
  if (!layout?.glyphs || isStandIn(layout, characters)) return []
  const drawn: DerivedTextGlyph[] = []
  for (const glyph of layout.glyphs) {
    const outline = glyph.commandsBlob === undefined ? null : blobs[glyph.commandsBlob]
    if (!outline) return []
    drawn.push(sceneGlyph(glyph, outline))
  }
  return drawn
}
