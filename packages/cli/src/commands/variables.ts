import type { VariablesResult } from '@kalka/core/rpc'

import { documentCommand } from '#cli/document-command'
import { bold, entity, list, summary } from '#cli/format'

/** Which variables a command reads. */
export const variableFilters = {
  collection: { type: 'string', description: 'Filter by collection name' },
  type: { type: 'string', description: 'Filter by type: COLOR, FLOAT, STRING, BOOLEAN' }
} as const

export default documentCommand({
  description: 'List design variables and collections',
  options: variableFilters,
  rpc: 'variables',
  request: ({ collection, type }) => ({ collection, type }),
  report: ({ collections, totalVariables, totalCollections }: VariablesResult) => {
    if (totalVariables === 0) return 'No variables found.'
    const blocks = collections.flatMap(({ name, modes, variables }) => {
      const rows = variables.map((variable) => ({
        header: variable.name,
        details: { value: variable.value, type: variable.type.toLowerCase() }
      }))
      return [bold(entity(name, modes.join(', '))), list(rows, { compact: true })]
    })
    return [...blocks, summary({ variables: totalVariables, collections: totalCollections })]
  }
})
