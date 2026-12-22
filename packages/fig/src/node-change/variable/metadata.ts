import { compact } from 'es-toolkit/array'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import {
  CODE_SYNTAX_PLATFORMS,
  VARIABLE_SCOPES,
  type PluginDataEntry,
  type Variable,
  type VariableCollection
} from '@kalka/scene-graph'

import { extractPluginData } from '../plugin-data'
import { mergePluginData } from '../plugin-export'
import {
  modeAttributePluginData,
  modeConditionsPluginData,
  tokenPluginData,
  withoutTokenPluginData
} from './token'

/** What a variable has besides its name, its type and its values. */
type VariableMetadata = Pick<
  Variable,
  | 'codeSyntax'
  | 'description'
  | 'hiddenFromPublishing'
  | 'key'
  | 'pluginData'
  | 'scopes'
  | 'version'
>

function filled<T>(items: T[]): T[] | undefined {
  return items.length > 0 ? items : undefined
}

/** Whether a word of a record is one of those Kalka knows. */
function isKnown<T extends string>(words: readonly T[], word: string): word is T {
  return words.some((known) => known === word)
}

/** The code names a record gives a variable, on the platforms Kalka knows. */
function readCodeSyntax({ codeSyntax }: NodeChange): Variable['codeSyntax'] {
  const names: NonNullable<Variable['codeSyntax']> = {}
  for (const { platform, value } of codeSyntax?.entries ?? [])
    if (value && isKnown(CODE_SYNTAX_PLATFORMS, platform)) names[platform] = value
  return isEmptyObject(names) ? undefined : names
}

export function readVariableMetadata(nc: NodeChange): VariableMetadata {
  const { variableScopes = [], key, version } = nc
  return {
    // Figma writes a description twice, under both names.
    description: nc.description ?? nc.symbolDescription ?? '',
    hiddenFromPublishing: nc.isPublishable === false,
    scopes: filled(variableScopes.filter((scope) => isKnown(VARIABLE_SCOPES, scope))),
    codeSyntax: readCodeSyntax(nc),
    pluginData: filled(withoutTokenPluginData(extractPluginData(nc))),
    // Records naming a library's variable do so by its key and version.
    ...(typeof key === 'string' && { key }),
    ...(typeof version === 'string' && { version })
  }
}

export function pluginDataNodeChange(entries: PluginDataEntry[] = []): NodeChange['pluginData'] {
  return filled(mergePluginData(entries))
}

/** The plugin data something had, with what Kalka keeps there itself written anew. */
function rewrittenPluginData(
  before: PluginDataEntry[] = [],
  ...own: (PluginDataEntry | undefined)[]
): NodeChange['pluginData'] {
  return pluginDataNodeChange([...withoutTokenPluginData(before), ...compact(own)])
}

export function variableMetadataNodeChange(
  variable: Variable,
  modeKey: (modeId: string) => string
): Partial<NodeChange> {
  const { scopes = [], codeSyntax = {}, description } = variable
  const names = Object.entries(codeSyntax).map(([platform, value]) => ({ platform, value }))
  const entries = names.filter(({ value }) => value)
  return {
    isPublishable: !variable.hiddenFromPublishing,
    variableScopes: filled(scopes) ?? ['ALL_SCOPES'],
    pluginData: rewrittenPluginData(variable.pluginData, tokenPluginData(variable, modeKey)),
    ...(description && { description, symbolDescription: description }),
    ...(entries.length > 0 && { codeSyntax: { entries } })
  }
}

export function collectionPluginDataNodeChange(
  collection: VariableCollection,
  modeKey: (modeId: string) => string
): NodeChange['pluginData'] {
  return rewrittenPluginData(
    collection.pluginData,
    modeConditionsPluginData(collection, modeKey),
    modeAttributePluginData(collection)
  )
}
