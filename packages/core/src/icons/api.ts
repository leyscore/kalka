import { uniq } from 'es-toolkit'
import { createFetch } from 'ofetch'
import * as v from 'valibot'

import { CollectionListJSON, CollectionsJSON } from './schema'
import type { IconCollection, IconifyResponse, IconSearchResult } from './types'

const DEFAULT_SEARCH_LIMIT = 5

type Query = Record<string, string | number | undefined>

/** The Iconify API, or a server that answers like it at `baseURL`. */
export function createIconifyAPIClient(
  fetch: typeof globalThis.fetch = globalThis.fetch,
  baseURL = 'https://api.iconify.design'
) {
  const server = createFetch({ fetch, defaults: { baseURL, retry: 0, timeout: 10_000 } })

  /** What the API sends for a path; `failure` says what went wrong, given the HTTP status. */
  async function ask<T>(path: string, query: Query, failure: (status: number) => string) {
    const answer = await server.raw<T>(path, { query, ignoreResponseError: true })
    if (!answer.ok) throw new Error(failure(answer.status))
    return answer._data
  }

  /** An answer as text, checked against its schema rather than trusted. */
  async function askFor<Schema extends v.GenericSchema<string, unknown>>(
    schema: Schema,
    path: string,
    query: Query,
    what: string
  ): Promise<v.InferOutput<Schema>> {
    const answer = await server.raw<string, 'text'>(path, {
      query,
      responseType: 'text',
      ignoreResponseError: true
    })
    if (!answer.ok) throw new Error(`Iconify API error: ${answer.status} for ${path}`)
    const { success, output } = v.safeParse(schema, answer._data ?? '')
    if (!success) throw new Error(`Iconify API returned an unexpected ${what}`)
    return output
  }

  return {
    /** The named icons of one set; the answer leaves out those that the set lacks. */
    async fetchCollection(prefix: string, names: string[]): Promise<IconifyResponse> {
      const failure = (status: number) => `Iconify API error: ${status} for prefix "${prefix}"`
      const icons = { icons: names.join(',') }
      return (
        (await ask<IconifyResponse>(`/${prefix}.json`, icons, failure)) ?? { prefix, icons: {} }
      )
    },

    async search(
      query: string,
      { limit, prefix }: { limit?: number; prefix?: string } = {}
    ): Promise<IconSearchResult> {
      const failure = (status: number) => `Iconify search error: ${status}`
      const found = await ask<IconSearchResult>('/search', { query, limit, prefix }, failure)
      const { icons = [], total = 0, collections = {} } = found ?? {}
      // The API sends 32 icons at least, however few it is asked for.
      return { icons: icons.slice(0, limit ?? DEFAULT_SEARCH_LIMIT), total, collections }
    },

    /** Every icon set the API serves, retired ones left out. */
    async collections(): Promise<IconCollection[]> {
      const sets = await askFor(CollectionsJSON, '/collections', {}, 'set list')
      return Object.entries(sets).flatMap(([prefix, { hidden, palette, ...set }]) => {
        if (hidden) return []
        const { name, total, category = null, license } = set
        const multicolor = palette === true
        return { prefix, name, total, category, license: license?.title ?? null, multicolor }
      })
    },

    /** Every icon in the set `prefix`, as `prefix:name`, in the set's own order. */
    async collectionIcons(prefix: string): Promise<string[]> {
      const set = await askFor(
        CollectionListJSON,
        '/collection',
        { prefix },
        `list for "${prefix}"`
      )
      const byCategory = Object.values(set.categories ?? {})
      return uniq([set.uncategorized ?? [], ...byCategory].flat()).map(
        (name) => `${prefix}:${name}`
      )
    }
  }
}
