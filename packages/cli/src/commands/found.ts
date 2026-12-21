import { optionalNumber } from '#cli/args'
import { layerTitle, list, plural, type NamedLayer } from '#cli/format'
import { heading, type Report } from '#cli/output'

/** What `find` and `query` share. */

export const searchOptions = <const Limit extends string>(limit: Limit) =>
  ({
    page: { type: 'string', description: 'Page name (default: all pages)' },
    limit: { type: 'string', description: `Max results (default: ${limit})`, default: limit }
  }) as const

export function searchRequest({ page, limit }: { page?: string; limit?: string }) {
  return { page, limit: optionalNumber(limit) }
}

export function layersFound(layers: readonly NamedLayer[]): Report {
  if (layers.length === 0) return 'No nodes found.'
  return [
    heading(`Found ${plural(layers.length, 'node')}`),
    list(layers.map((layer) => ({ header: layerTitle(layer) })))
  ]
}
