import { onTestFinished } from 'bun:test'

import { SkiaRenderer } from '@kalka/core/canvas'
import { initCanvasKit } from '@kalka/core/io'

import { stage, type Drawing } from '../stage'

/**
 * Frees what a test drew on once it is over, a renderer or a session of one. A renderer measures
 * text for every editor until its own is closed; left open, it would do so in the files tested
 * after this one, without their fonts. A hook of this module would only run for the first of the
 * files that import it.
 */
export function closeAfterTest(close: () => void): void {
  onTestFinished(close)
}

/** A stage that can draw, for what asks the renderer for the shape of a layer. */
export async function drawnStage(...drawings: Drawing[]) {
  const drawn = stage(drawings)
  const canvasKit = await initCanvasKit()
  const surface = canvasKit.MakeSurface(200, 200)
  if (!surface) throw new Error('No surface to draw on')
  const renderer = new SkiaRenderer(canvasKit, surface)
  drawn.editor.setCanvasKit(canvasKit, renderer)
  closeAfterTest(() => {
    drawn.editor.dispose()
    renderer.destroy()
  })
  return drawn
}
