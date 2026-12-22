import type { SceneGraph } from '@kalka/scene-graph'

import * as analysis from './analyze'
import type { RPCCommand } from './command'
import { nodeCommand } from './layer'
import { layersToNameCommand } from './naming'
import * as overview from './overview'
import type { PageItem } from './overview'
import * as search from './search'
import * as variables from './variables'

export type * from './analyze'
export type { RPCCommand, RPCFailure } from './command'
export type * from './overview'
export type * from './layer'
export { LAYERS_TO_NAME_LIMIT } from './naming'
export type * from './naming'
export type * from './search'
export type * from './variables'

type NamedPage = Pick<PageItem, 'id' | 'name'>

/** An open document of the app, as the app lists them to the CLI and the MCP server. */
export type AutomationDocumentSummary = {
  id: string
  name: string
  /** The file it was opened from or saved to. */
  path?: string
  /** Whether it has changes that file does not. */
  unsaved: boolean
  active: boolean
  pages: NamedPage[]
  current_page_id: NamedPage['id']
  current_page_name: NamedPage['name']
}

export const ALL_RPC_COMMANDS = [
  overview.infoCommand,
  overview.fontStatusCommand,
  overview.pagesCommand,
  overview.treeCommand,
  search.findCommand,
  search.queryCommand,
  nodeCommand,
  variables.variablesCommand,
  variables.tokensCommand,
  variables.collectionUsageCommand,
  layersToNameCommand,
  analysis.analyzeColorsCommand,
  analysis.analyzeTypographyCommand,
  analysis.analyzeSpacingCommand,
  analysis.analyzeClustersCommand,
  analysis.analyzeOverlapsCommand
] as RPCCommand[]

const COMMANDS = new Map(ALL_RPC_COMMANDS.map((command) => [command.name, command]))

/** Answers one command about `graph`; some answers come later, as a promise. */
export function executeRPCCommand(graph: SceneGraph, name: string, args: unknown): unknown {
  const command = COMMANDS.get(name)
  if (!command) throw new Error(`Unknown command: ${name}`)
  return command.execute(graph, args)
}
