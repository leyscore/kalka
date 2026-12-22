import {
  isUnsupportedVariableValue,
  layersUsingVariables,
  type SceneGraph,
  type Variable,
  type VariableType
} from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'

import {
  exportTokenFiles,
  exportTokenStylesheet,
  type TokenExport
} from '#core/tools/codegen/tokens'

import type { RPCCommand } from './command'

export interface VariablesArgs {
  /** Part of the collection's name, in any case. */
  collection?: string
  type?: string
}

export interface VariableItem {
  id: string
  name: string
  type: string
  /** The value in the active mode, written for a person to read. */
  value: string
}

export interface VariablesResult {
  /** The collections with at least one variable that passed the filters. */
  collections: Array<{ id: string; name: string; modes: string[]; variables: VariableItem[] }>
  /** Counted over the whole document, whatever the filters. */
  totalVariables: number
  totalCollections: number
}

function readableValue(graph: SceneGraph, { collectionId, valuesByMode }: Variable): string {
  const value = valuesByMode[graph.getActiveModeId(collectionId)]
  if (typeof value !== 'object') return String(value)
  if ('aliasId' in value) return `→ ${graph.variables.get(value.aliasId)?.name ?? value.aliasId}`
  if (isUnsupportedVariableValue(value)) return `${value.function}(…)`
  return colorToHex(value).toLowerCase()
}

export const variablesCommand: RPCCommand<VariablesArgs, VariablesResult> = {
  name: 'variables',
  execute(graph, { collection = '', type }) {
    const named = collection.toLowerCase()
    const kind = type?.toUpperCase()
    const collections = [...graph.variableCollections.values()]
      .filter(({ name }) => name.toLowerCase().includes(named))
      .map(({ id, name, modes }) => ({
        id,
        name,
        modes: modes.map((mode) => mode.name),
        variables: graph
          .getVariablesForCollection(id)
          .filter((variable) => !kind || variable.type === kind)
          .map((variable) => ({
            id: variable.id,
            name: variable.name,
            type: variable.type,
            value: readableValue(graph, variable)
          }))
      }))
    return {
      collections: collections.filter(({ variables }) => variables.length > 0),
      totalVariables: graph.variables.size,
      totalCollections: graph.variableCollections.size
    }
  }
}

export type TokensResult = TokenExport

export interface TokensArgs extends VariablesArgs {
  /** `css` when left out. */
  format?: string
}

const KINDS = ['COLOR', 'FLOAT', 'STRING', 'BOOLEAN'] as const satisfies readonly VariableType[]

function kindOf(written: string): VariableType {
  const kind = KINDS.find((known) => known === written.toUpperCase())
  if (kind) return kind
  throw new Error(`Unknown variable type: ${written}. Use ${KINDS.join(', ')}.`)
}

/** The format of a token stylesheet; the third one, `dtcg`, writes files instead. */
function stylesheetFormat(written: string): 'css' | 'tailwind' {
  if (written === 'css' || written === 'tailwind') return written
  throw new Error(`Unknown token format: ${written}. Use css, tailwind, or dtcg.`)
}

export const tokensCommand: RPCCommand<TokensArgs, TokensResult> = {
  name: 'tokens',
  execute(graph, { collection, format, type }) {
    if (format === 'dtcg') {
      const tokenCount = graph.variables.size
      return exportTokenFiles(graph).then(({ files, issues }) => ({
        css: '',
        tokenCount,
        issues,
        files
      }))
    }
    return exportTokenStylesheet(graph, {
      format: stylesheetFormat(format || 'css'),
      collection,
      type: type ? kindOf(type) : undefined
    })
  }
}

/** How much deleting a collection reaches: its variables, and the layers bound to them. */
function reachOf(graph: SceneGraph, { id }: Pick<VariableItem, 'id'>) {
  const collection = graph.variableCollections.get(id)
  if (!collection) throw new Error(`Collection "${id}" not found`)
  const { name, variableIds } = collection
  /** Layers bound to one of the variables, directly or through an alias. */
  const layers = layersUsingVariables(graph, variableIds).length
  return { id, name, variables: variableIds.length, layers }
}

export type CollectionUsageArgs = Pick<VariableItem, 'id'>
export type CollectionUsageResult = ReturnType<typeof reachOf>

export const collectionUsageCommand: RPCCommand<CollectionUsageArgs, CollectionUsageResult> = {
  name: 'collection_usage',
  execute: reachOf
}
