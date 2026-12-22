import type { CanvasKit } from 'canvaskit-wasm'

import { SkiaRenderer } from '#core/canvas/renderer'

/**
 * Lends `draw` a renderer of its own, for drawing apart from the canvas: a renderer remembers what
 * it drew by layer id, so layers in another state would show up in the caches of the editor's.
 * Null where there can be none.
 */
export async function withSpareRenderer<T>(
  ck: CanvasKit,
  draw: (renderer: SkiaRenderer) => Promise<T>
): Promise<T | null> {
  // What is drawn goes elsewhere, but a renderer needs a surface.
  const surface = ck.MakeSurface(1, 1)
  if (!surface) return null
  const renderer = new SkiaRenderer(ck, surface)
  try {
    return await draw(renderer)
  } finally {
    renderer.destroy()
  }
}
