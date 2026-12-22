import type { CanvasKit } from 'canvaskit-wasm'

import type { SkiaRenderer } from '#core/canvas'

/** How much of a document became PowerPoint's own elements. */
export interface PPTXExportStats {
  editable: number
  /** Layers drawn as pictures because PowerPoint has nothing that draws them. */
  fallback: number
  /** Layers with nothing to show. */
  skipped: number
  /** How many layers fell back to a picture for each reason. */
  fallbackReasons: Record<string, number>
}

export interface PPTXRasterizeOptions {
  /** Draw the layers' own fills, strokes, and effects without the layers in them. */
  paintOnly?: boolean
}

/** Draws layers as one PNG; null when they show nothing. */
export type PPTXRasterize = (
  nodeIds: string[],
  scale: number,
  options?: PPTXRasterizeOptions
) => Promise<Uint8Array | null>

export interface PPTXExportOptions {
  /** Pixels per scene unit in fallback pictures; 2 unless set. */
  fallbackScale?: number
  /**
   * Draws fallback pictures. Without one, layers are drawn alone, clear of what is behind them,
   * by `context`'s renderer or else a headless one.
   */
  rasterize?: PPTXRasterize
  /** The app's own renderer, which already has its fonts and images. */
  context?: { canvasKit?: CanvasKit; renderer?: SkiaRenderer }
  /** Told how the export went once the file is written. */
  onStats?: (stats: PPTXExportStats) => void
}
