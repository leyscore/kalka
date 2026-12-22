import { mean, pick } from 'es-toolkit'

import { encodePathCommandsBlob } from '@kalka/fig/node-change'
import type { SceneNode } from '@kalka/scene-graph'

import { weightToStyle } from '#core/text/fonts'
import { getGlyphOutlineMetricsSync } from '#core/text/opentype'
import { calibratePathTextLayout, layoutPathTextFromAdvances } from '#core/text/path'

type Lettering = Pick<SceneNode, 'derivedTextGlyphs' | 'strokeGeometry'>

/**
 * The outlines of a text on a path once its characters change: those of its font, set along the
 * same curve from where the text started and as far off it. Nothing when the layer is not such a
 * text or its font is not loaded; the graph then drops the old outlines.
 */
export function pathTextEditChanges(
  layer: SceneNode | undefined,
  changes: Partial<SceneNode>
): Partial<Lettering> {
  const { text } = changes
  if (layer?.type !== 'TEXT' || !layer.textPathBox || typeof text !== 'string') return {}
  // The stroke's shapes are those of the old text: the renderer makes them again from the glyphs.
  const lettered = (derivedTextGlyphs: Lettering['derivedTextGlyphs']) => ({
    derivedTextGlyphs,
    strokeGeometry: []
  })
  if (text.trim() === '') return lettered(null)

  const { textPathData: curve, textPathBox: box, derivedTextGlyphs: old } = layer
  if (!curve || !old?.length) return {}
  // Changed together with the text, the typography is the new one.
  const { fontFamily, fontWeight, italic, fontSize, letterSpacing } = {
    ...layer,
    ...pick(changes, ['fontFamily', 'fontWeight', 'italic', 'fontSize', 'letterSpacing'])
  }
  const outlines = getGlyphOutlineMetricsSync(text, {
    family: fontFamily,
    style: weightToStyle(fontWeight, italic),
    size: fontSize
  })
  const place = outlines && calibratePathTextLayout(old, curve, box)
  if (!place) return {}

  const glyphs = outlines.map(({ commands, advance }) => ({
    commandsBlob: encodePathCommandsBlob(commands, fontSize),
    fontSize,
    // In ems, letter spacing included.
    advance: (advance + letterSpacing) / fontSize
  }))
  const { anchor, offsets } = place
  const start = { anchor, offset: mean(offsets) }
  const set = layoutPathTextFromAdvances(curve, box, start, glyphs)
  return set ? lettered(set) : {}
}
