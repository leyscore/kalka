import { difference, uniqBy } from 'es-toolkit/array'
import { isPlainObject } from 'es-toolkit/predicate'

/** The name DTCG gives a token that stands for its whole group. */
const ROOT = '$root'

/** The path of a token no name is left for. */
const UNNAMED = 'token'

/**
 * A layer-panel name as a token path: `Brand/Primary` is `["Brand", "Primary"]`. Token names
 * cannot hold `{`, `}`, or `.`, which become `-`, nor start with `$`; Kalka's extension keeps the
 * original of a name that changed.
 */
export function tokenPath(name: string): string[] {
  const path: string[] = []
  for (const part of name.split('/')) {
    const segment = part.trim()
    if (segment) path.push(segment.replace(/[{}.]/g, '-').replace(/^\$+/, '') || UNNAMED)
  }
  return path.length > 0 ? path : [UNNAMED]
}

/** The layer-panel name of a token path. */
export function pathName(path: readonly string[]): string {
  return path.filter((segment) => segment !== ROOT).join('/')
}

/** A reference to the token at a path. */
export function tokenReference(path: readonly string[]): string {
  return `{${path.join('.')}}`
}

/**
 * A name a file can have: `-` stands for separators and what file systems refuse, and leading
 * dots go, so no name such as `..` reaches outside the export's folder.
 */
export function fileSegment(name: string): string {
  // eslint-disable-next-line no-control-regex -- A name with a control character cannot be saved on Windows.
  const allowed = name.replace(/[/\\:*?"<>|\u0000-\u001F]/g, '-')
  return allowed.replace(/^[.\s]+/, '').trim() || 'Untitled'
}

export interface TokenPlacement<Key> {
  placed: Map<Key, string[]>
  /** What another token had already taken the path of. */
  duplicates: Key[]
}

/** A path as one string that no other path has, whatever its names hold. */
const pathKey = (path: readonly string[]) => path.join('\u0000')

/**
 * Gives each token its place in the tree. A DTCG group is not itself a token, so one that shares
 * its path with a group, such as `Space` beside `Space/Small`, becomes that group's `$root`.
 */
export function placeTokens<Key>(
  entries: ReadonlyArray<{ key: Key; path: readonly string[] }>
): TokenPlacement<Key> {
  const groups = new Set(
    entries.flatMap(({ path }) =>
      path.slice(1).map((_, index) => pathKey(path.slice(0, index + 1)))
    )
  )
  const places = entries.map(({ key, path }) => ({
    key,
    path: groups.has(pathKey(path)) ? [...path, ROOT] : [...path]
  }))
  const firsts = uniqBy(places, ({ path }) => pathKey(path))
  return {
    placed: new Map(firsts.map(({ key, path }) => [key, path])),
    duplicates: difference(places, firsts).map(({ key }) => key)
  }
}

/** Tokens nested into groups by the path each was placed at. */
export function tokenTree(
  tokens: ReadonlyArray<{ path: readonly string[]; token: unknown }>
): Record<string, unknown> {
  const tree: Record<string, unknown> = {}
  for (const { path, token } of tokens) {
    const name = path.at(-1)
    if (name === undefined) continue
    const group = path.slice(0, -1).reduce((parent, segment) => {
      const known = parent[segment]
      if (isPlainObject(known)) return known
      const added: Record<string, unknown> = {}
      parent[segment] = added
      return added
    }, tree)
    group[name] = token
  }
  return tree
}
