import { partition } from 'es-toolkit/array'
import { isPlainObject } from 'es-toolkit/predicate'
import * as v from 'valibot'

import {
  documentTokens,
  mergedTokens,
  modeInfo,
  tokenKey,
  type ReadToken,
  type TokenDocument
} from './document'
import { TokenFiles, type DesignTokenReadIssue, type DesignTokenSourceFile } from './files'

export type { ReadToken } from './document'
export type { DesignTokenReadIssue, DesignTokenSourceFile } from './files'

export interface ReadMode {
  name: string
  tokens: ReadToken[]
  isDefault: boolean
  condition: string | undefined
}

export interface ReadCollection {
  name: string
  modes: ReadMode[]
  modeAttribute: string | undefined
}

export interface DesignTokenBundle {
  collections: ReadCollection[]
  /** Tokens made of several values: typography and shadows become styles, others nothing. */
  composites: ReadToken[]
  issues: DesignTokenReadIssue[]
}

/** What the one mode of a collection without modes is called. */
const ONLY_MODE = 'Mode 1'

function plainCollection(name: string, modes: ReadMode[]): ReadCollection {
  return { name, modes, modeAttribute: undefined }
}

function plainMode(name: string, tokens: ReadToken[], isDefault: boolean): ReadMode {
  return { name, tokens, isDefault, condition: undefined }
}

// --- Resolvers ---

/** A file by `$ref`, or tokens written in place. */
const SourceSchema = v.record(v.string(), v.unknown())
const ResolverSchema = v.object({
  version: v.string(),
  sets: v.optional(v.record(v.string(), v.object({ sources: v.array(SourceSchema) })), {}),
  modifiers: v.optional(
    v.record(
      v.string(),
      v.object({
        contexts: v.record(v.string(), v.array(SourceSchema)),
        default: v.optional(v.string())
      })
    ),
    {}
  ),
  resolutionOrder: v.array(v.unknown())
})

const isResolver = (content: TokenDocument) => 'resolutionOrder' in content && 'version' in content

/** What a resolver's sources hold together, and the first that says what collection it is of. */
function readSources(files: TokenFiles, from: string, sources: readonly TokenDocument[]) {
  const documents: TokenDocument[] = []
  for (const source of sources) {
    const { $ref } = source
    const content = typeof $ref === 'string' ? files.open($ref, from) : source
    if (content) documents.push(content)
  }
  const infos = documents.map(modeInfo)
  return {
    tokens: mergedTokens(documents),
    info: infos.find(({ collection }) => collection) ?? infos.at(-1) ?? {}
  }
}

/**
 * The collections a resolver makes: one of a single mode for each set, and one with a mode per
 * context for each modifier. The names its files record win over the resolver's own, which an
 * export has to change when two collections share a name.
 */
function readResolver(files: TokenFiles, path: string, content: TokenDocument): ReadCollection[] {
  const parsed = v.safeParse(ResolverSchema, content)
  if (!parsed.success) {
    files.issues.push({ kind: 'invalid-file', file: path })
    return []
  }
  const sets = Object.entries(parsed.output.sets).map(([name, { sources }]): ReadCollection => {
    const { tokens, info } = readSources(files, path, sources)
    const { collection, mode = ONLY_MODE, condition, modeAttribute } = info
    const modes = [{ name: mode, tokens, isDefault: true, condition }]
    return { name: collection ?? name, modes, modeAttribute }
  })
  const modifiers = Object.entries(parsed.output.modifiers).map(
    ([name, { contexts, default: chosen }]): ReadCollection => {
      const modes = Object.entries(contexts).map(([context, sources], index) => ({
        ...readSources(files, path, sources),
        context,
        isDefault: chosen === undefined ? index === 0 : context === chosen
      }))
      return {
        name: modes.find(({ info }) => info.collection)?.info.collection ?? name,
        modes: modes.map(({ context, tokens, info, isDefault }) => ({
          name: info.mode ?? context,
          tokens,
          isDefault,
          condition: info.condition
        })),
        modeAttribute: modes.find(({ info }) => info.modeAttribute)?.info.modeAttribute
      }
    }
  )
  return [...sets, ...modifiers]
}

// --- Tokens Studio themes ---

const THEMES = '$themes'
const ThemesSchema = v.array(
  v.object({
    name: v.string(),
    group: v.optional(v.string(), 'Themes'),
    selectedTokenSets: v.optional(v.record(v.string(), v.string()), {})
  })
)
type Themes = v.InferOutput<typeof ThemesSchema>

/**
 * The collections of Tokens Studio's themes, which Penpot writes too: each group of themes is
 * one, with a mode per theme that holds the sets the theme enables. A set that themes only refer
 * to, as they do to primitives, is a collection of its own.
 */
function readThemes(themes: Themes, setNamed: (name: string) => TokenDocument): ReadCollection[] {
  const groups = new Map<string, ReadMode[]>()
  const enabled = new Set<string>()
  const mentioned = new Set<string>()
  for (const { name, group, selectedTokenSets } of themes) {
    const [on, off] = partition(
      Object.keys(selectedTokenSets),
      (set) => selectedTokenSets[set] === 'enabled'
    )
    for (const set of on) enabled.add(set)
    for (const set of off) mentioned.add(set)
    const modes = groups.get(group) ?? []
    groups.set(group, [
      ...modes,
      plainMode(name, mergedTokens(on.map(setNamed)), modes.length === 0)
    ])
  }
  const primitives = [...mentioned].filter((set) => !enabled.has(set))
  return [
    ...primitives.map((set) =>
      plainCollection(set, [plainMode(ONLY_MODE, documentTokens(setNamed(set)), true)])
    ),
    ...[...groups].map(([name, modes]) => plainCollection(name, modes))
  ]
}

/** Themes from a file of their own, whose sets are files beside it, or from one with its sets. */
function themesIn(files: TokenFiles, path: string, content: TokenDocument): ReadCollection[] {
  const isApart = files.nameOf(path) === THEMES
  // A file of themes is a list, which reads as a document of its items by index.
  const parsed = v.safeParse(ThemesSchema, isApart ? Object.values(content) : content[THEMES])
  if (!parsed.success) return []
  files.use(path)
  return readThemes(parsed.output, (name) => {
    const set = isApart ? files.beside(path, `${name}.json`) : content[name]
    return isPlainObject(set) ? set : {}
  })
}

// --- Plain files ---

/**
 * A mode for each file nothing else spoke for. Files make a collection together when they share a
 * folder, since two collections can have one name; loose ones when they name one collection, or
 * none.
 */
function readModeFiles(files: TokenFiles): ReadCollection[] {
  const collections = new Map<string, ReadCollection>()
  for (const [path, content] of files.unused()) {
    const info = modeInfo(content)
    const folder = files.folderOf(path)
    const key = folder || (info.collection ?? '')
    const known = collections.get(key)
    const name = info.collection ?? (folder.split('/').at(-1) || 'Tokens')
    const collection = known ?? plainCollection(name, [])
    collections.set(key, collection)
    collection.modeAttribute ??= info.modeAttribute
    collection.modes.push({
      name: info.mode ?? files.nameOf(path),
      tokens: documentTokens(content),
      isDefault: info.default ?? !known,
      condition: info.condition
    })
  }
  return [...collections.values()]
}

// --- Composite tokens ---

const COMPOSITE_TYPES: ReadonlySet<string | undefined> = new Set([
  'typography',
  'shadow',
  'border',
  'gradient',
  'transition',
  'strokeStyle',
  'cubicBezier'
])

/** Takes composite tokens out of the collections, along with collections that had only those. */
function withoutComposites(collections: readonly ReadCollection[]) {
  const composites = new Map<string, ReadToken>()
  const kept = collections.map((collection) => ({
    ...collection,
    modes: collection.modes.map((mode) => {
      const [composite, tokens] = partition(mode.tokens, ({ type }) => COMPOSITE_TYPES.has(type))
      for (const token of composite) composites.set(tokenKey(token), token)
      return { ...mode, tokens }
    })
  }))
  return {
    collections: kept.filter(({ modes }) => modes.some(({ tokens }) => tokens.length > 0)),
    composites: [...composites.values()]
  }
}

/**
 * Reads the token files someone picked into collections and their modes. A resolver, Tokens
 * Studio's themes, or what Kalka writes in each file says how they combine; files that say
 * nothing are each a mode of a collection named after their folder, as in Figma.
 */
export function readDesignTokens(picked: readonly DesignTokenSourceFile[]): DesignTokenBundle {
  const files = new TokenFiles(picked)
  const collections: ReadCollection[] = []
  for (const [path, content] of files.unused().filter(([, it]) => isResolver(it))) {
    files.use(path)
    collections.push(...readResolver(files, path, content))
  }
  // Themes can use up the files after them, so each is looked at only when its turn comes.
  for (const [path, content] of files.unused()) {
    if (!files.isUsed(path)) collections.push(...themesIn(files, path, content))
  }
  collections.push(...readModeFiles(files))
  return { ...withoutComposites(collections), issues: files.issues }
}
