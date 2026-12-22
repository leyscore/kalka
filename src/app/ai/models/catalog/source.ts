import * as v from 'valibot'

import { readCacheJSON, writeCacheJSON } from '@/app/cache'

const CATALOG_URL = 'https://models.dev/api.json'
const CACHE_KEY = 'models-dev/catalog'
const CACHE_LIFETIME_MS = 24 * 60 * 60 * 1000

/** Only the shape of an entry is checked; what its fields say is read with care. */
const Field = v.optional(v.unknown())
const WithOutput = v.optional(v.looseObject({ output: Field }))
const Model = v.looseObject({
  name: Field,
  status: Field,
  release_date: Field,
  attachment: Field,
  tool_call: Field,
  /** US dollars for a million tokens. */
  cost: Field,
  limit: WithOutput,
  modalities: WithOutput
})
const Catalog = v.record(v.string(), v.object({ models: v.optional(v.record(v.string(), Model)) }))

/** A model as models.dev describes it. */
export type ModelsDevModel = v.InferOutput<typeof Model>
type ModelsDevCatalog = v.InferOutput<typeof Catalog>

/** The catalog from models.dev, or null when it cannot be reached or makes no sense. */
async function download(fetcher: typeof fetch): Promise<ModelsDevCatalog | null> {
  try {
    const response = await fetcher(CATALOG_URL)
    if (!response.ok) throw new Error(`models.dev answered ${response.status}`)
    // One malformed entry must not break the model picker, so the answer is validated in full.
    return v.parse(v.pipe(v.string(), v.parseJson(), Catalog), await response.text())
  } catch {
    // Expected offline: the lists then show the models Kalka recommends.
    console.warn('[Models] The models.dev catalog is unavailable')
    return null
  }
}

async function cachedOrDownloaded(): Promise<ModelsDevCatalog | null> {
  const cached = await readCacheJSON(CACHE_KEY, Catalog, CACHE_LIFETIME_MS)
  if (cached) return cached
  const catalog = await download(globalThis.fetch)
  if (catalog) await writeCacheJSON(CACHE_KEY, catalog)
  return catalog
}

let shared: Promise<ModelsDevCatalog | null> | null = null

/** One catalog for the whole app, kept a day. A failed load is tried again the next time. */
async function sharedCatalog(): Promise<ModelsDevCatalog | null> {
  const loading = (shared ??= cachedOrDownloaded())
  const catalog = await loading.catch(() => null)
  if (!catalog && shared === loading) shared = null
  return catalog
}

/** The models.dev catalog; `fetcher` replaces the network, and with it the shared copy. */
export function modelsDevCatalog(fetcher?: typeof fetch): Promise<ModelsDevCatalog | null> {
  return fetcher && fetcher !== globalThis.fetch ? download(fetcher) : sharedCatalog()
}

export function resetModelsDevCatalogForTests(): void {
  shared = null
}
