import { meanBy, sumBy } from 'es-toolkit'

import type { AnalyzeClustersResult } from '@kalka/core/rpc'
import { calcClusterConfidence } from '@kalka/core/tools'

import { documentCommand } from '#cli/document-command'
import { list, summary } from '#cli/format'
import { heading } from '#cli/output'

const options = {
  limit: { type: 'string', description: 'Max clusters to show', default: '20' },
  'min-size': { type: 'string', description: 'Min node size in px', default: '30' },
  'min-count': { type: 'string', description: 'Min instances to form cluster', default: '2' }
} as const

type Cluster = AnalyzeClustersResult['clusters'][number]

/** Layers whose sides differ by no more than this many pixels are the same size. */
const SAME_SIZE = 4

const EXAMPLES_SHOWN = 3

/** `FRAME` as `Frame` */
const typeName = (type: string) => type.slice(0, 1) + type.slice(1).toLowerCase()

/** `FRAME:100x50|TEXT:2,VECTOR:1`, the type of a layer and those in it, as `Frame > [Text×2, Vector]`. */
function structure(signature: string): string {
  const [outer, inner] = signature.split('|')
  const [type] = outer.split(':')
  if (!type) return signature
  if (!inner) return typeName(type)
  const children = inner.split(',').map((child) => {
    const [childType, count] = child.split(':')
    return Number(count) > 1 ? `${typeName(childType)}×${count}` : typeName(childType)
  })
  return `${typeName(type)} > [${children.join(', ')}]`
}

/** The average size of the layers, and how far apart they are when they differ. */
function sizeLabel(layers: Cluster['nodes']): string {
  const side = (name: 'width' | 'height') => {
    const lengths = layers.map((layer) => layer[name])
    return {
      average: Math.round(meanBy(lengths, (length) => length)),
      spread: Math.max(...lengths) - Math.min(...lengths)
    }
  }
  const width = side('width')
  const height = side('height')
  const spread = Math.max(width.spread, height.spread)
  const size = `${width.average}×${height.average}`
  return spread <= SAME_SIZE ? size : `${size} (±${spread}px)`
}

function clusterRow({ nodes, signature }: Cluster) {
  const [first] = nodes
  const name = `${first.type.toLowerCase()} "${first.name}"`
  return {
    header: `${nodes.length}× ${name} (${calcClusterConfidence(nodes)}% match)`,
    details: {
      size: sizeLabel(nodes),
      structure: structure(signature),
      examples: nodes
        .slice(0, EXAMPLES_SHOWN)
        .map(({ id }) => id)
        .join(', ')
    }
  }
}

export default documentCommand({
  description: 'Find repeated design patterns (potential components)',
  options,
  rpc: 'analyze_clusters',
  request: (args) => ({
    limit: Number(args.limit),
    minSize: Number(args['min-size']),
    minCount: Number(args['min-count'])
  }),
  report: ({ clusters, totalNodes }: AnalyzeClustersResult) => {
    if (clusters.length === 0) return 'No repeated patterns found.'
    return [
      heading('Repeated patterns'),
      list(clusters.map(clusterRow), { numbered: true }),
      summary({
        clusters: clusters.length,
        'total nodes': totalNodes,
        clustered: sumBy(clusters, ({ nodes }) => nodes.length)
      })
    ]
  }
})
