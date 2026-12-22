import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from 'bun:test'

import { effectScope, nextTick, reactive, ref, toRaw } from 'vue'

import { createModelProfileDraft } from '@/app/ai/models'
import {
  listCatalogModels,
  resetModelsDevCatalogForTests,
  resolveModelPrice,
  resolveModelsDevModel
} from '@/app/ai/models/catalog'
import { useProfileModelSelection } from '@/app/ai/models/settings/profile-editor/selection'

import { fetchStub } from '#tests/helpers/fetch'

let web: Mock<typeof fetch>
beforeEach(() => {
  web = spyOn(globalThis, 'fetch')
})
afterEach(() => {
  resetModelsDevCatalogForTests()
  web.mockRestore()
})

/** models.dev listing these models of one provider. */
const listing = (provider: string, models: Record<string, unknown>) =>
  fetchStub(async () => Response.json({ [provider]: { models } }))
const down = fetchStub(async () => new Response(null, { status: 503 }))

/** A model that draws, as models.dev describes it. */
const drawing = (name: string, more: object = {}) => ({
  name,
  tool_call: true,
  modalities: { output: ['text'] },
  ...more
})

describe('what models.dev says of a model', () => {
  test('is found for a dated version, with what it can do', async () => {
    const catalog = listing('anthropic', {
      'claude-sonnet-4-6': drawing('Sonnet', { attachment: true, limit: { output: 64_000 } })
    })
    const id = 'claude-sonnet-4-6-20260301'
    expect(await resolveModelsDevModel('anthropic', id, catalog)).toEqual({
      id,
      name: 'Sonnet',
      status: 'active',
      capabilities: ['tools', 'vision'],
      recommendedMaxOutputTokens: 64_000
    })
    expect(await resolveModelsDevModel('openai-compatible', 'own', catalog)).toBeNull()
  })

  test('includes its price, the cache at that of the input unless it has its own', async () => {
    const catalog = listing('openai', {
      full: { cost: { input: 2, output: 10, cache_read: 0.2, cache_write: 2.5 } },
      plain: { cost: { input: 1, output: 4 } },
      silent: {}
    })
    const price = (model: string) => resolveModelPrice('openai', model, catalog)
    expect(await price('full')).toEqual({ input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 })
    expect(await price('plain')).toMatchObject({ cacheRead: 1 })
    expect(await price('silent')).toBeNull()
  })

  test('is asked for once by all who want it, and again if that failed', async () => {
    web.mockImplementationOnce(down)
    web.mockImplementation(listing('openai', { late: drawing('Late') }))
    const find = () => resolveModelsDevModel('openai', 'late')
    expect(await find()).toBeNull()
    const found = await Promise.all([find(), find()])
    expect(found.map((model) => model?.name)).toEqual(['Late', 'Late'])
    expect(web).toHaveBeenCalledTimes(2)
  })
})

describe('the models offered', () => {
  const idsOf = (models: { id: string }[]) => models.map(({ id }) => id)

  test('are those we recommend, in our words, then the latest that draw', async () => {
    const models = await listCatalogModels(
      'openai',
      listing('openai', {
        'gpt-6.1-sol': drawing('Sol of models.dev', {
          attachment: true,
          release_date: '2026-07-09'
        }),
        recent: drawing('Recent', { release_date: '2026-09-01' }),
        retired: drawing('Retired', { status: 'deprecated' }),
        painter: drawing('Painter', { modalities: { output: ['image'] } }),
        mute: drawing('Mute', { tool_call: false }),
        vague: { tool_call: true },
        broken: { tool_call: true, modalities: { output: 'text' } }
      })
    )
    expect(models[0]).toMatchObject({
      id: 'gpt-6.1-sol',
      name: 'GPT-6.1 Sol',
      tag: 'Best',
      capabilities: ['tools', 'vision'],
      releaseDate: '2026-07-09'
    })
    const others = idsOf(models).slice(1)
    expect(others).toContain('recent')
    for (const id of ['retired', 'painter', 'mute', 'vague', 'broken'])
      expect(others).not.toContain(id)
  })

  test('are those we recommend if models.dev is down or makes no sense', async () => {
    const offline = await listCatalogModels('anthropic', down)
    expect(offline[0]).toMatchObject({ id: 'claude-sonnet-5-5', tag: 'Best for design' })
    const senseless = listing('anthropic', { 'claude-sonnet-5': null })
    expect(await listCatalogModels('anthropic', senseless)).toEqual(offline)
  })

  test.each([
    ['openai', ['gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-luna']],
    ['zai', ['glm-5v-turbo']]
  ] as const)('of %s are known to read images even offline', async (provider, ids) => {
    const models = await listCatalogModels(provider, down)
    const readers = models.filter(({ capabilities }) => capabilities?.includes('vision'))
    expect(idsOf(readers)).toEqual(expect.arrayContaining([...ids]))
  })
})

test('a model chosen in the form fills in what is known of it, until its provider changes', async () => {
  web.mockImplementation(
    listing('openai', {
      listed: drawing('Listed', { attachment: true, limit: { output: 32_000 } })
    })
  )
  const words = {
    recommendedModels: 'Recommended',
    latestModels: 'Latest',
    allModels: 'All',
    latest: 'New',
    customModelGroup: 'Your own',
    customModel: 'Other'
  }
  const form = effectScope()
  try {
    const empty = { providerID: 'openai', modelID: '', customModelID: '', name: '' } as const
    const draft = reactive({ ...createModelProfileDraft(), ...empty })
    const selection = form.run(() => useProfileModelSelection(draft, ref(words)))
    if (!selection) throw new Error('The form did not open')
    const isListed = () => selection.modelOptions.value.some(({ value }) => value === 'listed')
    for (let wait = 0; wait < 20 && !isListed(); wait++) await Bun.sleep(0)

    selection.updateModel('listed')
    expect(toRaw(draft)).toMatchObject({
      name: 'Listed',
      capabilities: ['tools', 'vision'],
      maxOutputTokens: 32_000
    })
    selection.updateProvider('deepseek')
    await nextTick()
    expect(selection.providerDef.value.id).toBe('deepseek')
    expect(draft.capabilities).toEqual(['tools'])
  } finally {
    form.stop()
  }
})
