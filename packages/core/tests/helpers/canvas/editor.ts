import { afterEach } from 'bun:test'

import { SkiaRenderer } from '@kalka/core/canvas'
import { initCanvasKit } from '@kalka/core/io'

import { stage, type Drawing } from '../stage'

const open: (() => void)[] = []

/** Frees what a test drew on once it is over, a renderer or a session of one. */
export function closeAfterTest(close: () => void): void {
  open.push(close)
}

// A renderer measures text for every editor until its own is closed; left open, it would do so
// in the files tested after this one, without their fonts.
afterEach(() => {
  for (const close of open.splice(0).reverse()) close()
})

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
