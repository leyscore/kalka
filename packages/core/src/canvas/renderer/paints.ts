import type { SkiaRenderer } from '#core/canvas/renderer'
import { DEFAULT_FONT_SIZE } from '#core/constants'

export function initializeRendererPaints(r: SkiaRenderer): void {
  const ck = r.ck

  r.fillPaint = new ck.Paint()
  r.fillPaint.setStyle(ck.PaintStyle.Fill)
  r.fillPaint.setAntiAlias(true)

  r.strokePaint = new ck.Paint()
  r.strokePaint.setStyle(ck.PaintStyle.Stroke)
  r.strokePaint.setAntiAlias(true)

  r.auxFill = new ck.Paint()
  r.auxFill.setStyle(ck.PaintStyle.Fill)
  r.auxFill.setAntiAlias(true)

  r.opacityPaint = new ck.Paint()
  r.effectLayerPaint = new ck.Paint()
  r.textFont = new ck.Font(null, DEFAULT_FONT_SIZE)
}
