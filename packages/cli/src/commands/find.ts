import type { FindNodeResult } from '@kalka/core/rpc'

import { documentCommand } from '#cli/document-command'
import { option } from '#cli/options'

import { layersFound, searchOptions, searchRequest } from './found'

const options = {
  name: option('Node name (partial match, case-insensitive)'),
  type: option('Node type: FRAME, TEXT, RECTANGLE, INSTANCE, etc.'),
  ...searchOptions('100')
} as const

export default documentCommand({
  description: 'Find nodes by name or type',
  options,
  rpc: 'find',
  request: (args) => ({ name: args.name, type: args.type, ...searchRequest(args) }),
  report: (layers: FindNodeResult[]) => layersFound(layers)
})
