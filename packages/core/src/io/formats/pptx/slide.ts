import type PptxGenJS from 'pptxgenjs'

import type { PPTXGeometryContext } from './geometry'
import type { PPTXExportStats, PPTXRasterize } from './types'

/** A slide being filled, and what every element on it is made with. */
export interface SlideContext extends PPTXGeometryContext {
  slide: PptxGenJS.Slide
  /** Whether the frame reaches the slide's edges, so the slide's background can stand for it. */
  isFilled: boolean
  rasterize: PPTXRasterize
  fallbackScale: number
  stats: PPTXExportStats
}
