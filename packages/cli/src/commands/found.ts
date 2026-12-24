import { optionalNumber } from '#cli/args'
import { layerTitle, list, plural, type NamedLayer } from '#cli/format'
import { option } from '#cli/options'
import { heading, type Report } from '#cli/output'

/** What `find` and `query` share. */

export const searchOptions = <const Limit extends string>(limit: Limit) =>
  ({
    page: option('Page name (default: all pages)'),
    limit: option(`Max results (default: ${limit})`, { default: limit })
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
