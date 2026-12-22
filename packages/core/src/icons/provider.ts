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
  /** Looks in this set alone, by its short name (`lucide`). */
  prefix?: string
  limit?: number
}

/**
 * A source of icons. Kalka ships with Iconify, and a host can hand over another, for example a
 * company's own set. Whatever is worth caching, the source caches.
 */
export interface IconProvider {
  /** The sets it has. */
  collections(): Promise<IconCollection[]>
  /** Full names of all the icons of a set. */
  browse(prefix: string): Promise<string[]>
  search(query: string, options?: IconSearchOptions): Promise<IconSearchResult>
  /** The drawings of some icons. An unknown name is missing from the result. */
  icons(names: readonly string[], size: number): Promise<Map<string, IconData>>
  /** The same icons as SVG text to show in a list. What can be recolored uses `currentColor`. */
  previews(names: readonly string[]): Promise<Map<string, string>>
}

/** Cuts a full name into its set and its icon; null when it lacks either. */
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

/** A longer list is cut into several requests, or its URL would be refused. */
const NAMES_PER_REQUEST = 100

/**
 * Iconify's public API as a source of icons. Each set is asked in its own request, and what arrives
 * is kept, so an icon seen in a search is placed without another one.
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
    const data = built.get(key) ?? buildIconData(icon, { prefix, name: iconName }, size)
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
