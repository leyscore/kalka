import type { InfoResult } from '@kalka/core/rpc'

import { documentCommand } from '#cli/document-command'
import { histogram, kv, summary } from '#cli/format'
import { heading } from '#cli/output'

export default documentCommand({
  description: 'Show document info (pages, node counts, fonts)',
  rpc: 'info',
  report: ({ pages, totalNodes, pageCounts, types, fonts }: InfoResult) => {
    const layersPerPage = Object.entries(pageCounts).map(([label, value]) => ({ label, value }))
    return [
      heading(`${pages} pages, ${totalNodes} nodes`),
      histogram(layersPerPage, { unit: 'nodes' }),
      summary(types),
      fonts.length > 0 ? kv('Fonts', fonts.join(', ')) : undefined
    ]
  }
})
