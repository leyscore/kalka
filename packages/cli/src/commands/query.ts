import type { QueryNodeResult } from '@kalka/core/rpc'

import { documentCommand } from '#cli/document-command'

import { layersFound, searchOptions, searchRequest } from './found'

const options = {
  selector: {
    type: 'positional',
    description: 'XPath selector (e.g., //FRAME[@width < 300], //TEXT[contains(@name, "Label")])',
    required: true
  },
  ...searchOptions('1000')
} as const

export default documentCommand({
  description: 'Query nodes using XPath selectors',
  options,
  rpc: 'query',
  request: (args) => ({ selector: args.selector, ...searchRequest(args) }),
  report: (layers: QueryNodeResult[]) =>
    layersFound(
      layers.map((layer) => ({ ...layer, name: `${layer.name}  ${layer.width}×${layer.height}` }))
    )
})
