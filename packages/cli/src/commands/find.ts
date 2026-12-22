import type { FindNodeResult } from '@kalka/core/rpc'

import { documentCommand } from '#cli/document-command'

import { layersFound, searchOptions, searchRequest } from './found'

const options = {
  name: { type: 'string', description: 'Node name (partial match, case-insensitive)' },
  type: { type: 'string', description: 'Node type: FRAME, TEXT, RECTANGLE, INSTANCE, etc.' },
  ...searchOptions('100')
} as const

export default documentCommand({
  description: 'Find nodes by name or type',
  options,
  rpc: 'find',
  request: (args) => ({ name: args.name, type: args.type, ...searchRequest(args) }),
  report: (layers: FindNodeResult[]) => layersFound(layers)
})
