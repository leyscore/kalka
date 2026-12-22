import { iconToHTML, iconToSVG } from '@iconify/utils'
import { chunk, groupBy, uniq } from 'es-toolkit'

import { createIconifyAPIClient } from './api'
import { buildIconData } from './svg'
import type {
  IconCollection,
  IconData,
  IconifyIconEntry,
  IconifyResponse,
  IconSearchResult
} from './types'

export interface IconSearchOptions {
  /** Only icons from this set, such as `lucide`. */
  prefix?: string
  limit?: number
}

/**
 * Where icons come from: their search, their paths, and their previews. Hosts pass one to the
 * renderer, tools, and the app, so another source, such as a bundled or self-hosted set, can
 * stand in for Iconify. A provider owns its cache.
 */
export interface IconProvider {
  /** The icon sets to choose from, for filtering a search or browsing one set. */
  collections(): Promise<IconCollection[]>
  /** Every icon in the set `prefix`, as `prefix:name`, for browsing without a query. */
  browse(prefix: string): Promise<string[]>
  search(query: string, options?: IconSearchOptions): Promise<IconSearchResult>
  /** Each named icon at `size`, by name; names the source lacks are left out. */
  icons(names: readonly string[], size: number): Promise<Map<string, IconData>>
  /**
   * Each named icon as SVG markup for pickers to show, painted in `currentColor` where the icon
   * takes its color; names the source lacks are left out.
   */
  previews(names: readonly string[]): Promise<Map<string, string>>
}

/** `prefix:name` split, or null when the name has no set. */
export function parseIconName(name: string): { prefix: string; iconName: string } | null {
  const [, prefix, iconName] = /^([^:]+):(.+)$/s.exec(name) ?? []
  return prefix ? { prefix, iconName } : null
}

function parsed(name: string) {
  const parts = parseIconName(name)
  if (parts) return { name, ...parts }
  throw new Error(
    `Invalid icon name "${name}". Use prefix:name format (e.g. lucide:heart, mdi:home)`
  )
}

/** An icon's body with the box it is drawn in. */
type BoxedIcon = Required<IconifyIconEntry>

/** An icon in a set's answer, under its own name or one it is also known by. */
function iconIn(set: IconifyResponse, name: string): BoxedIcon | null {
  const icon = set.icons[name] ?? set.icons[set.aliases?.[name]?.parent ?? '']
  if (!icon) return null
  const { width = set.width ?? 24, height = set.height ?? 24 } = icon
  return { body: icon.body, width, height }
}

/** Answers that are asked for once and then shared, but asked for again after a failure. */
class Answers<T> {
  readonly #byKey = new Map<string, Promise<T>>()

  has(key: string): boolean {
    return this.#byKey.has(key)
  }

  get(key: string): Promise<T> | undefined {
    return this.#byKey.get(key)
  }

  keep(key: string, answer: Promise<T>): Promise<T> {
    this.#byKey.set(key, answer)
    void answer.catch(() => this.#byKey.delete(key))
    return answer
  }
}

/** Names per request, so the query string of a long list stays well within URL limits. */
const NAMES_PER_REQUEST = 100

/**
 * Icons from the Iconify API, fetched one request per set and cached by name, so search
 * previews and placed icons share what was loaded.
 */
export function createIconifyProvider(client = createIconifyAPIClient()): IconProvider {
  /** Each icon asked for so far, or null for one that its set lacks. */
  const icons = new Answers<BoxedIcon | null>()
  const sets = new Answers<string[]>()
  const catalogue = new Answers<IconCollection[]>()
  const built = new Map<string, IconData>()

  /** The named icons that there are, asking for those that were not asked for yet. */
  async function load(names: readonly string[]): Promise<Map<string, BoxedIcon>> {
    const unknown = uniq(names.filter((name) => !icons.has(name))).map(parsed)
    for (const [prefix, wanted] of Object.entries(groupBy(unknown, (icon) => icon.prefix)))
      for (const part of chunk(wanted, NAMES_PER_REQUEST)) {
        const answer = client.fetchCollection(
          prefix,
          part.map(({ iconName }) => iconName)
        )
        for (const { name, iconName } of part)
          void icons.keep(
            name,
            answer.then((set) => iconIn(set, iconName))
          )
      }

    const loaded = await Promise.all(
      names.map(async (name) => [name, await icons.get(name)] as const)
    )
    return new Map(loaded.flatMap(([name, icon]) => (icon ? [[name, icon]] : [])))
  }

  function build(name: string, icon: BoxedIcon, size: number): IconData {
    const key = `${name}@${size}`
    const { prefix, iconName } = parsed(name)
    const data =
      built.get(key) ?? buildIconData(icon, prefix, iconName, icon.width, icon.height, size)
    built.set(key, data)
    return data
  }

  return {
    search: (query, options) => client.search(query, options),
    collections: () => catalogue.get('') ?? catalogue.keep('', client.collections()),
    browse: (prefix) => sets.get(prefix) ?? sets.keep(prefix, client.collectionIcons(prefix)),

    async icons(names, size) {
      const loaded = await load(names)
      return new Map([...loaded].map(([name, icon]) => [name, build(name, icon, size)]))
    },

    async previews(names) {
      const loaded = await load(names)
      return new Map(
        [...loaded].map(([name, icon]) => {
          const { body, attributes } = iconToSVG(icon)
          return [name, iconToHTML(body, attributes)]
        })
      )
    }
  }
}
