import type { CanvasKit, GrDirectContext, Surface } from 'canvaskit-wasm'

/** GPU memory CanvasKit keeps for textures, glyph atlases and images between pictures. */
const GPU_CACHE_BYTES = 96 * 1024 * 1024

/**
 * The worker's WebGL context: one offscreen canvas resized for each picture, drawn by Skia on the
 * GPU and handed over as a bitmap that stays in GPU memory, so no pixel is read back or copied.
 */
export class GpuTarget {
  private lost = false

  private constructor(
    private readonly ck: CanvasKit,
    private readonly canvas: OffscreenCanvas,
    private readonly context: GrDirectContext,
    /** The largest side WebGL draws a picture at. */
    private readonly maxSide: number
  ) {
    canvas.addEventListener('webglcontextlost', () => {
      this.lost = true
    })
  }

  /** The GPU target, or null where the worker has no WebGL to draw with. */
  static start(ck: CanvasKit): GpuTarget | null {
    if (typeof OffscreenCanvas === 'undefined') return null
    try {
      const canvas = new OffscreenCanvas(1, 1)
      // No depth buffer and no multisampling: Skia antialiases edges itself, as on the CPU.
      const handle = ck.GetWebGLContext(canvas, {
        alpha: 1,
        antialias: 0,
        depth: 0,
        premultipliedAlpha: 1,
        preserveDrawingBuffer: 0
      })
      // CanvasKit made the context; asking the canvas again hands back the same one.
      const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
      if (!handle || !gl) return null
      const context = ck.MakeWebGLContext(handle)
      if (!context) return null
      context.setResourceCacheLimitBytes(GPU_CACHE_BYTES)
      const maxSide = Math.min(
        Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)),
        Number(gl.getParameter(gl.MAX_TEXTURE_SIZE))
      )
      return new GpuTarget(ck, canvas, context, maxSide)
    } catch {
      return null
    }
  }

  /** Whether the GPU still draws; once its context is lost, pictures go back to the CPU. */
  get usable(): boolean {
    return !this.lost
  }

  /** A surface of `width` × `height` device pixels on the GPU; null when it cannot draw one. */
  surface(width: number, height: number): Surface | null {
    if (this.lost || width > this.maxSide || height > this.maxSide) return null
    this.canvas.width = width
    this.canvas.height = height
    return this.ck.MakeOnScreenGLSurface(this.context, width, height, this.ck.ColorSpace.SRGB)
  }

  /** What `surface` drew, as a bitmap left in GPU memory; the canvas starts blank again. */
  take(surface: Surface): ImageBitmap | null {
    surface.flush()
    return this.lost ? null : this.canvas.transferToImageBitmap()
  }
}
