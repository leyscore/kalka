import { isPlainObject } from 'es-toolkit/predicate'
import * as v from 'valibot'

import { pathName } from './paths'
import { kalkaExtension } from './types'

/** A parsed token file: groups and tokens by name. */
export type TokenDocument = Record<string, unknown>

/** A token as a file has it, with what it takes from the groups around it. */
export interface ReadToken {
  /** Where references find it, `$root` included. */
  path: string[]
  /** The name Kalka kept when the path could not hold it, or else the path as a name. */
  name: string
  /** Its own `$type`, or the nearest group's. */
  type: string | undefined
  value: unknown
  description: string | undefined
  extensions: Record<string, unknown>
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : undefined)

function extensionsOf({ $extensions }: TokenDocument): Record<string, unknown> {
  return isPlainObject($extensions) ? $extensions : {}
}

const NameSchema = v.object({ name: v.optional(v.string()) })

function keptName(extensions: Record<string, unknown>): string | undefined {
  const kept = v.safeParse(NameSchema, kalkaExtension(extensions))
  return kept.success ? kept.output.name : undefined
}

function readToken(token: TokenDocument, path: string[], inherited: string | undefined): ReadToken {
  const extensions = extensionsOf(token)
  return {
    path,
    name: keptName(extensions) ?? pathName(path),
    type: textOf(token.$type) ?? inherited,
    value: token.$value,
    description: textOf(token.$description),
    extensions
  }
}

function groupTokens(
  group: TokenDocument,
  path: readonly string[],
  inherited?: string
): ReadToken[] {
  const type = textOf(group.$type) ?? inherited
  return Object.entries(group).flatMap(([name, child]) => {
    const isEntry = name === '$root' || !name.startsWith('$')
    if (!isEntry || !isPlainObject(child)) return []
    const at = [...path, name]
    return '$value' in child ? [readToken(child, at, type)] : groupTokens(child, at, type)
  })
}

/** Every token in a file, whatever groups it is in. */
export function documentTokens(content: TokenDocument): ReadToken[] {
  return groupTokens(content, [])
}

/** A token's path as references write it. */
export function tokenKey({ path }: ReadToken): string {
  return path.join('.')
}

/** The tokens of several files read as one: a later token replaces an earlier one at its path. */
export function mergedTokens(documents: Iterable<TokenDocument>): ReadToken[] {
  const merged = new Map<string, ReadToken>()
  for (const content of documents) {
    for (const token of documentTokens(content)) merged.set(tokenKey(token), token)
  }
  return [...merged.values()]
}

const ModeInfoSchema = v.object({
  collection: v.optional(v.string()),
  mode: v.optional(v.string()),
  default: v.optional(v.boolean()),
  condition: v.optional(v.string()),
  modeAttribute: v.optional(v.string())
})
export type ModeInfo = v.InferOutput<typeof ModeInfoSchema>

/** What a file Kalka wrote says of the collection and mode it holds; nothing for another's. */
export function modeInfo(content: TokenDocument): ModeInfo {
  const info = v.safeParse(ModeInfoSchema, kalkaExtension(extensionsOf(content)))
  return info.success ? info.output : {}
}
