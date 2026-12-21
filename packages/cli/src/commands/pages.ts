import type { PageItem } from '@kalka/core/rpc'

import { documentCommand } from '#cli/document-command'
import { entity, list, plural } from '#cli/format'
import { heading } from '#cli/output'

export default documentCommand({
  description: 'List pages in a document',
  rpc: 'pages',
  report: (pages: PageItem[]) => {
    const rows = pages.map(({ id, name, nodes }) => ({
      header: entity('page', name, id),
      details: { nodes }
    }))
    return [heading(plural(pages.length, 'page')), list(rows, { compact: true })]
  }
})
