import {
  isUnsupportedVariableValue,
  layersUsingVariables,
  type SceneGraph,
  type Variable,
  type VariableType
} from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'

import { exportTokenStylesheet, type TokenExport } from '#core/tools/codegen/tokens'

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

export interface TokensArgs {
  format?: string
  collection?: string
  type?: string
}

export type TokensResult = TokenExport

const VARIABLE_TYPES: readonly VariableType[] = ['COLOR', 'FLOAT', 'STRING', 'BOOLEAN']

function variableType(value: string | undefined): VariableType | undefined {
  if (!value) return undefined
  const type = VARIABLE_TYPES.find((candidate) => candidate === value.toUpperCase())
  if (!type) throw new Error(`Unknown variable type: ${value}. Use ${VARIABLE_TYPES.join(', ')}.`)
  return type
}

/** W3C design token files instead of a stylesheet, for `--format dtcg`. */
async function designTokenFiles(graph: SceneGraph): Promise<TokensResult> {
  const { designTokenIssueMessage, exportDesignTokens } =
    await import('#core/io/formats/design-tokens')
  const { files, issues } = exportDesignTokens(graph)
  return {
    css: '',
    tokenCount: graph.variables.size,
    issues: issues.map(designTokenIssueMessage),
    files
  }
}

export const tokensCommand: RPCCommand<TokensArgs, TokensResult> = {
  name: 'tokens',
  execute: (graph, args) => {
    if (args.format === 'dtcg') return designTokenFiles(graph)
    if (args.format && args.format !== 'css' && args.format !== 'tailwind')
      throw new Error(`Unknown token format: ${args.format}. Use css, tailwind, or dtcg.`)
    return exportTokenStylesheet(graph, {
      format: args.format === 'tailwind' ? 'tailwind' : 'css',
      collection: args.collection,
      type: variableType(args.type)
    })
  }
}

export interface CollectionUsageArgs {
  id: string
}

export interface CollectionUsageResult {
  id: string
  name: string
  variables: number
  /** Layers bound to one of its variables, directly or through an alias. */
  layers: number
}

/** How much a collection's deletion reaches: its variables and the layers bound to them. */
export const collectionUsageCommand: RPCCommand<CollectionUsageArgs, CollectionUsageResult> = {
  name: 'collection_usage',
  execute: (graph, args) => {
    const collection = graph.variableCollections.get(args.id)
    if (!collection) throw new Error(`Collection "${args.id}" not found`)
    return {
      id: collection.id,
      name: collection.name,
      variables: collection.variableIds.length,
      layers: layersUsingVariables(graph, collection.variableIds).length
    }
  }
}
