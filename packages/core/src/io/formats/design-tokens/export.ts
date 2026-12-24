import { omitBy } from 'es-toolkit/object'
import { isEmptyObject, isUndefined } from 'es-toolkit/predicate'

import {
  isUnsupportedVariableValue,
  type SceneGraph,
  type Variable,
  type VariableCollection,
  type VariableCollectionMode
} from '@kalka/scene-graph'

import { fileSegment, placeTokens, tokenPath, tokenReference, tokenTree } from './paths'
import { resolverDocument, type ResolverEntry, type ResolverMode } from './resolver'
import { styleTokens, withOriginalName } from './styles'
import {
  KALKA_EXTENSION,
  type DesignToken,
  type DesignTokenFile,
  type DesignTokenIssue
} from './types'
import { literalTokenValue, variableTokenType } from './values'

export interface DesignTokenExport {
  files: DesignTokenFile[]
  issues: DesignTokenIssue[]
}

/** What DTCG recommends calling the resolver. */
export const RESOLVER_FILE = 'tokens.resolver.json'
/** Where styles go: Figma refuses a file with typography or shadows, so modes keep to values. */
export const STYLES_FILE = 'styles.tokens.json'
/** What the resolver lists the styles as. */
const STYLES_SET = 'Styles'

/** Each name with a number after it when an earlier one, or one in `reserved`, has it already. */
function distinct(names: readonly string[], ...reserved: string[]): string[] {
  const taken = new Set(reserved)
  return names.map((name) => {
    let free = name
    for (let next = 2; taken.has(free); next++) free = `${name} ${next}`
    taken.add(free)
    return free
  })
}

/** A variable where its token goes. */
interface PlacedVariable {
  variable: Variable
  collection: VariableCollection
  path: string[]
}

/** Writes a document's variables and styles, noting what it has to leave out. */
class TokenExporter {
  readonly files: DesignTokenFile[] = []
  readonly issues: DesignTokenIssue[] = []
  /** Every variable with a token, by id. */
  private readonly placed = new Map<string, PlacedVariable>()

  constructor(private readonly graph: SceneGraph) {}

  export(): void {
    const collections = [...this.graph.variableCollections.values()]
    const variables = collections.map((collection) => this.place(collection))
    const references = new Map([...this.placed].map(([id, { path }]) => [id, path]))
    const styles = styleTokens(this.graph, references)
    this.issues.push(...styles.issues)
    const hasStyles = styles.tokens.length > 0

    const folders = distinct(collections.map(({ name }) => fileSegment(name)))
    const names = distinct(
      collections.map(({ name }) => name),
      ...(hasStyles ? [STYLES_SET] : [])
    )
    const entries = collections.map((collection, index): ResolverEntry => {
      const modes = this.writeModes(collection, folders[index], variables[index])
      return { name: names[index], modes }
    })
    if (hasStyles) {
      this.files.push({ path: STYLES_FILE, content: tokenTree(styles.tokens) })
      const file = { name: STYLES_SET, path: STYLES_FILE, isDefault: true }
      entries.push({ name: STYLES_SET, modes: [file] })
    }
    if (this.files.length > 0) {
      this.files.push({ path: RESOLVER_FILE, content: resolverDocument(entries) })
    }
  }

  /** Finds a collection's variables their places; one whose place is taken has no token. */
  private place(collection: VariableCollection): PlacedVariable[] {
    const entries = collection.variableIds.flatMap((id) => {
      const variable = this.graph.variables.get(id)
      return variable ? [{ key: variable, path: tokenPath(variable.name) }] : []
    })
    const { placed, duplicates } = placeTokens(entries)
    for (const { name } of duplicates) {
      this.issues.push({ kind: 'duplicate-path', collection: collection.name, token: name })
    }
    return Array.from(placed, ([variable, path]) => {
      const entry = { variable, collection, path }
      this.placed.set(variable.id, entry)
      return entry
    })
  }

  /** Writes a file for each mode of a collection. */
  private writeModes(
    { name, modes, defaultModeId, modeAttribute }: VariableCollection,
    folder: string,
    variables: readonly PlacedVariable[]
  ): ResolverMode[] {
    const fileNames = distinct(modes.map((mode) => fileSegment(mode.name)))
    const modeNames = distinct(modes.map((mode) => mode.name))
    return modes.map((mode, index) => {
      const path = `${folder}/${fileNames[index]}.tokens.json`
      const isDefault = mode.modeId === defaultModeId
      const tokens = variables.flatMap((entry) => {
        const token = this.variableToken(entry, mode)
        if (!token) return []
        return [
          { path: entry.path, token: withOriginalName(token, entry.variable.name, entry.path) }
        ]
      })
      const info = {
        collection: name,
        mode: mode.name,
        default: isDefault,
        condition: mode.condition,
        modeAttribute
      }
      const $extensions = { [KALKA_EXTENSION]: omitBy(info, isUndefined) }
      this.files.push({ path, content: { ...tokenTree(tokens), $extensions } })
      return { name: modeNames[index], path, isDefault }
    })
  }

  /** A variable's token in one mode; undefined, with the reason noted, when it has no value. */
  private variableToken(
    { variable, collection }: PlacedVariable,
    mode: VariableCollectionMode
  ): DesignToken | undefined {
    const leaveOut = (kind: 'missing-value' | 'missing-alias' | 'unsupported-expression') => {
      const where = { collection: collection.name, mode: mode.name, token: variable.name }
      this.issues.push({ kind, ...where })
      return undefined
    }
    const { modeId } = mode
    if (!Object.hasOwn(variable.valuesByMode, modeId)) return leaveOut('missing-value')
    const value = variable.valuesByMode[modeId]
    if (isUnsupportedVariableValue(value)) return leaveOut('unsupported-expression')

    const extensions: Record<string, unknown> = {}
    let $value: unknown
    if (typeof value === 'object' && 'aliasId' in value) {
      const target = this.placed.get(value.aliasId)
      if (!target) return leaveOut('missing-alias')
      $value = tokenReference(target.path)
      // A reference has no way to name another collection, so Figma's own field does.
      if (target.collection.id !== collection.id) {
        extensions['com.figma.aliasData'] = {
          targetVariableName: target.variable.name,
          targetVariableSetName: target.collection.name
        }
      }
    } else {
      $value = literalTokenValue(variable, value)
    }
    if (variable.type === 'BOOLEAN') extensions['com.figma.type'] = 'boolean'

    const { unit, scopes, codeSyntax, hiddenFromPublishing } = variable
    const expression = variable.expressions?.[modeId]?.css
    const own = omitBy(
      {
        unit,
        expression,
        scopes,
        codeSyntax,
        hiddenFromPublishing: hiddenFromPublishing || undefined
      },
      isUndefined
    )
    if (!isEmptyObject(own)) extensions[KALKA_EXTENSION] = own
    const token: DesignToken = { $type: variableTokenType(variable), $value }
    if (variable.description) token.$description = variable.description
    if (!isEmptyObject(extensions)) token.$extensions = extensions
    return token
  }
}

/**
 * A document's variables and styles as design tokens: a file for each mode of each collection,
 * which Figma imports as a mode, one for text and effect styles, and a resolver that combines
 * them. What DTCG has no place for is under `$extensions["design.kalka"]`, so Kalka reads its
 * own export back without a loss.
 */
export function exportDesignTokens(graph: SceneGraph): DesignTokenExport {
  const exporter = new TokenExporter(graph)
  exporter.export()
  return { files: exporter.files, issues: exporter.issues }
}
