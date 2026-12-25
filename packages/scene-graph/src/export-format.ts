/**
 * The formats a layer's export settings can name, in the order the Export panel lists them. Each
 * is the id of an export adapter in `@kalka/core`, which holds its label and options.
 */
export const EXPORT_FORMAT_IDS = [
  'png',
  'jpg',
  'webp',
  'svg',
  'pdf',
  'pptx',
  'html',
  'astro',
  'react',
  'shopify',
  'wordpress'
] as const

export type ExportFormatId = (typeof EXPORT_FORMAT_IDS)[number]

const KNOWN_IDS: ReadonlySet<unknown> = new Set(EXPORT_FORMAT_IDS)

export function isExportFormatId(id: unknown): id is ExportFormatId {
  return KNOWN_IDS.has(id)
}
