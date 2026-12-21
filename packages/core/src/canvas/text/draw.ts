import type { Canvas } from 'canvaskit-wasm'

import type { Fill, SceneNode } from '@kalka/scene-graph'

import { skiaColor } from '#core/canvas/paint/brushes'
import type { SkiaRenderer } from '#core/canvas/renderer'
import { BLACK } from '#core/constants'

import { textVerticalOffset } from './paragraph'
import { withTextParagraph } from './prepared'
import { drawSavedGlyphs, savedGlyphsStandFor } from './saved-glyphs'

/** Text on a path may leave its box, once a file saved where its glyphs or strokes go. */
function overflowsBox(node: SceneNode): boolean {
  return (
    node.textPathData !== null &&
    ((node.derivedTextGlyphs?.length ?? 0) > 0 || node.strokeGeometry.length > 0)
  )
}

function clipsToBox(node: SceneNode): boolean {
  const fixed = node.textAutoResize === 'NONE' || node.textAutoResize === 'TRUNCATE'
  return fixed && !overflowsBox(node)
}

function drawParagraph(r: SkiaRenderer, canvas: Canvas, node: SceneNode, fill?: Fill): void {
  const { fill: brush } = r.brushes
  // Letters take a gradient or an image straight from the brush; masking them would blur edges.
  const shaded = fill !== undefined && fill.type !== 'SOLID'
  const color = shaded ? skiaColor(r.ck, BLACK) : brush.getColor()
  const options = { halfLeading: true, foregroundPaint: shaded ? brush : undefined }
  withTextParagraph(r, node, color, options, (paragraph) =>
    canvas.drawParagraph(paragraph, 0, textVerticalOffset(node, paragraph.getHeight()))
  )
}

/** The picture of the text sent along by whoever had its fonts. */
function drawSentPicture(r: SkiaRenderer, canvas: Canvas, node: SceneNode): boolean {
  const sent = node.textPicture && r.isTextPictureCurrent(node) ? node.textPicture : null
  const picture = sent && r.ck.MakePicture(sent)
  if (!picture) return false
  canvas.drawPicture(picture)
  picture.delete()
  return true
}

function drawContent(r: SkiaRenderer, canvas: Canvas, node: SceneNode, fill?: Fill): void {
  if (savedGlyphsStandFor(node, fill) && drawSavedGlyphs(r, canvas, node)) return
  const readiness = r.nodeFontReadiness(node)
  if (readiness === 'pending') return
  if (readiness === 'exhausted') {
    if (!drawSentPicture(r, canvas, node)) drawSavedGlyphs(r, canvas, node)
    return
  }
  // Having the font is no reason to straighten text a file placed along a path.
  if (node.textPathData !== null && drawSavedGlyphs(r, canvas, node)) return
  if (r.fontsLoaded && r.fontProvider) drawParagraph(r, canvas, node, fill)
}

/**
 * Draws a layer's text with what the fill brush is loaded with. The glyphs a file saved come
 * first when they can stand for the text, then the text itself once its fonts are here.
 */
export function renderText(r: SkiaRenderer, canvas: Canvas, node: SceneNode, fill?: Fill): void {
  if (!node.text) return
  canvas.save()
  if (clipsToBox(node)) {
    const box = r.ck.LTRBRect(0, 0, node.width, node.height)
    canvas.clipRect(box, r.ck.ClipOp.Intersect, false)
  }
  drawContent(r, canvas, node, fill)
  canvas.restore()
}
