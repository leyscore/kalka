import * as v from 'valibot'

import type { AIProviderID, ModelOption } from '@kalka/core/constants'

import { modelsDevCatalog, type ModelsDevModel } from '@/app/ai/models/catalog/source'
import { providerDefinition } from '@/app/ai/models/provider'
import { outputTokensInRange } from '@/app/ai/models/shape'
import type { ModelPrice } from '@/app/usage/summarize'

export { resetModelsDevCatalogForTests } from '@/app/ai/models/catalog/source'

type Fetcher = typeof fetch | undefined

/** The name models.dev knows each provider by; the others have no list of models there. */
const CATALOG_NAMES: Partial<Record<AIProviderID, string>> = {
  openrouter: 'openrouter',
  anthropic: 'anthropic',
  openai: 'openai',
  google: 'google',
  deepseek: 'deepseek',
  zai: 'zhipuai',
  minimax: 'minimax'
}

function modelOption(id: string, model: ModelsDevModel): ModelOption {
  const { name, status, release_date: releaseDate } = model
  const option: ModelOption = {
    id,
    name: typeof name === 'string' && name ? name : id,
    capabilities: [
      ...(model.tool_call === true ? (['tools'] as const) : []),
      ...(model.attachment === true ? (['vision'] as const) : [])
    ],
    status: status === 'beta' || status === 'deprecated' ? status : 'active'
  }
  const longestReply = model.limit?.output
  if (typeof longestReply === 'number' && Number.isFinite(longestReply)) {
    option.recommendedMaxOutputTokens = outputTokensInRange(longestReply)
  }
  if (typeof releaseDate === 'string') option.releaseDate = releaseDate
  return option
}

/** Whether a model can draw: it calls tools, writes text, and is still offered. */
function canDesign({ tool_call: toolCall, status, modalities }: ModelsDevModel): boolean {
  const output = modalities?.output
  const writes = Array.isArray(output) && output.includes('text')
  return toolCall === true && status !== 'deprecated' && writes
}

/** A recommended model as Kalka words it, with what the catalog knows better. */
function recommend(curated: ModelOption, listed: ModelOption | undefined): ModelOption {
  if (!listed) return curated
  const { capabilities, recommendedMaxOutputTokens } = listed
  return {
    ...listed,
    ...curated,
    capabilities: capabilities ?? curated.capabilities,
    recommendedMaxOutputTokens: recommendedMaxOutputTokens ?? curated.recommendedMaxOutputTokens
  }
}

/** What models.dev lists for a provider; nothing for one it does not have, or while offline. */
async function vendorEntries(providerID: AIProviderID, fetcher: Fetcher) {
  const vendor = CATALOG_NAMES[providerID] ?? ''
  const catalog = vendor ? await modelsDevCatalog(fetcher) : null
  return { vendor, entries: catalog?.[vendor]?.models }
}

/** A provider's models: those Kalka recommends, then what the catalog lists, newest first. */
export async function listCatalogModels(
  providerID: AIProviderID,
  fetcher?: Fetcher
): Promise<ModelOption[]> {
  const curated = providerDefinition(providerID)?.models ?? []
  const { entries } = await vendorEntries(providerID, fetcher)
  if (!entries) return curated

  const listed = new Map<string, ModelOption>()
  for (const [id, model] of Object.entries(entries)) {
    if (canDesign(model)) listed.set(id, modelOption(id, model))
  }
  const recommended = curated.map((model) => recommend(model, listed.get(model.id)))
  for (const { id } of curated) listed.delete(id)
  const newestFirst = [...listed.values()].sort((left, right) =>
    (right.releaseDate ?? '').localeCompare(left.releaseDate ?? '')
  )
  return [...recommended, ...newestFirst]
}

/** The names a model may be listed under: without its provider, its date or its variant. */
function* listedNames(provider: string, modelID: string): Generator<string> {
  yield modelID
  const prefix = `${provider}/`
  const name = modelID.startsWith(prefix) ? modelID.slice(prefix.length) : modelID
  yield name
  yield name.replace(/-\d{8}$/, '')
  yield name.replace(/:[a-z0-9-]+$/, '')
}

async function listedModel(
  providerID: AIProviderID,
  modelID: string,
  fetcher?: Fetcher
): Promise<ModelsDevModel | null> {
  if (!modelID) return null
  const { vendor, entries } = await vendorEntries(providerID, fetcher)
  if (!entries) return null
  for (const name of listedNames(vendor, modelID)) {
    if (Object.hasOwn(entries, name)) return entries[name]
  }
  return null
}

/** What models.dev knows of a model typed by its ID, or null when it is not listed. */
export async function resolveModelsDevModel(
  providerID: AIProviderID,
  modelID: string,
  fetcher?: Fetcher
): Promise<ModelOption | null> {
  const listed = await listedModel(providerID, modelID, fetcher)
  return listed && modelOption(modelID, listed)
}

const dollars = v.pipe(v.number(), v.minValue(0))
const Price = v.object({
  input: dollars,
  output: dollars,
  cache_read: v.optional(dollars),
  cache_write: v.optional(dollars)
})

/** What a model costs with an API key, or null when models.dev does not say. */
export async function resolveModelPrice(
  providerID: AIProviderID,
  modelID: string,
  fetcher?: Fetcher
): Promise<ModelPrice | null> {
  const listed = await listedModel(providerID, modelID, fetcher)
  const price = v.safeParse(Price, listed?.cost)
  if (!price.success) return null
  const { cache_read: cacheRead, cache_write: cacheWrite, input, output } = price.output
  // Without a price of its own, the cache is billed like the rest.
  return { input, output, cacheRead: cacheRead ?? input, cacheWrite: cacheWrite ?? input }
}
