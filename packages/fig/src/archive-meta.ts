import * as v from 'valibot'

import type { Color, Rect, Size } from '@kalka/scene-graph/primitives'

/** What an archive's `meta.json` records about the file and its `thumbnail.png`. */
export interface FigArchiveMeta {
  fileName: string
  /** The background of the page the thumbnail shows. */
  backgroundColor: Color
  /** The thumbnail's size in pixels. */
  thumbnailSize: Size
  /** The page-space rectangle the thumbnail shows. */
  renderCoordinates: Rect
  exportedAt: Date
}

const number = v.number()

/** The `meta.json` Figma's "Save local copy…" writes: these keys, and only these. */
export const FigArchiveMetaSchema = v.strictObject({
  client_meta: v.strictObject({
    background_color: v.strictObject({ r: number, g: number, b: number, a: number }),
    thumbnail_size: v.strictObject({ width: number, height: number }),
    render_coordinates: v.strictObject({ x: number, y: number, width: number, height: number })
  }),
  file_name: v.string(),
  developer_related_links: v.array(v.unknown()),
  exported_at: v.pipe(v.string(), v.isoTimestamp())
})

export type FigArchiveMetaJSON = v.InferOutput<typeof FigArchiveMetaSchema>

/**
 * The `meta.json` Figma's "Save local copy…" writes, in its key order. Colour channels are
 * rounded to the 32-bit floats the canvas records store, so they read as Figma's do.
 */
export function figArchiveMetaJSON(meta: FigArchiveMeta): string {
  const { backgroundColor: color, thumbnailSize: size, renderCoordinates: shown } = meta
  return JSON.stringify({
    client_meta: {
      background_color: {
        r: Math.fround(color.r),
        g: Math.fround(color.g),
        b: Math.fround(color.b),
        a: Math.fround(color.a)
      },
      thumbnail_size: { width: size.width, height: size.height },
      render_coordinates: { x: shown.x, y: shown.y, width: shown.width, height: shown.height }
    },
    file_name: meta.fileName,
    developer_related_links: [],
    exported_at: meta.exportedAt.toISOString()
  } satisfies FigArchiveMetaJSON)
}

/** Decode an archive's `meta.json`, failing on malformed JSON and on a shape Figma does not write. */
export function readFigArchiveMeta(text: string) {
  return v.safeParse(v.pipe(v.string(), v.parseJson(), FigArchiveMetaSchema), text)
}

/** Any `meta.json` object, its keys in the order they were written. */
const AnyMetaSchema = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.unknown()))

/**
 * `text`, a `meta.json`, recording `fileName` with every other key as it was: `text` itself when
 * it already does, and null when it records no name.
 */
export function renamedMetaJSON(text: string, fileName: string): string | null {
  const meta = v.safeParse(AnyMetaSchema, text)
  if (!meta.success || typeof meta.output.file_name !== 'string') return null
  return meta.output.file_name === fileName
    ? text
    : JSON.stringify({ ...meta.output, file_name: fileName })
}
