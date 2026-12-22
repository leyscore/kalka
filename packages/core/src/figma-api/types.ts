import type { RasterExportFormat } from '#core/io/formats/raster'

type MatrixRow = [number, number, number]

export type FigmaTransform = [MatrixRow, MatrixRow]

/** What a raster export may be asked: its pixels per unit, its file, and where the nodes are. */
export interface ExportImageOptions {
  /** The page holding the nodes; the current page when left out. */
  pageId?: string
  format?: RasterExportFormat
  quality?: number
  scale?: number
}
