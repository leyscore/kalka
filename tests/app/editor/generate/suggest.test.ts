import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { refreshAIProviderStatus } from '@/app/ai/chat/storage'
import { aiModelSettings, setModelConnectionAPIKey, type AIModelProfile } from '@/app/ai/models'
import { nearestShape, selectedSpot, type Spot } from '@/app/editor/generate/spot'
import { canSuggestPrompt, suggestPrompt, type PromptRequest } from '@/app/editor/generate/suggest'
import { createEditorStore } from '@/app/editor/session'

import {
  connectionTo,
  freshInstall,
  modelSettings,
  savedModel
} from '#tests/helpers/ai/model-settings'
import { fetchStub } from '#tests/helpers/fetch'

const CONNECTION = connectionTo('openrouter')
const settings = aiModelSettings.value
let asked: string[] = []
let answer = '"Hikers on a ridge at dawn,\n soft light"'
let fetching = spyOn(globalThis, 'fetch')

beforeEach(async () => {
  asked = []
  answer = '"Hikers on a ridge at dawn,\n soft light"'
  fetching = spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async (input, init) => {
      asked.push(await new Request(input, init).text())
      const message = { role: 'assistant', content: answer }
      return Response.json({
        id: 'test',
        model: 'test',
        created: 0,
        object: 'chat.completion',
        choices: [{ index: 0, message, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
      })
    })
  )
})
afterEach(async () => {
  fetching.mockRestore()
  await setModelConnectionAPIKey(CONNECTION.id, '')
  aiModelSettings.value = settings
})

async function connect(fields: Partial<AIModelProfile> = {}, sees = true) {
  const model = savedModel('writer', 'openrouter', fields)
  aiModelSettings.value = modelSettings([CONNECTION], [model], { vision: sees ? 'design' : null })
  await setModelConnectionAPIKey(CONNECTION.id, 'my-key')
  await refreshAIProviderStatus()
}

/** A screen about hiking with an empty spot at its top and words around it. */
function hikingScreen() {
  const store = createEditorStore(new SceneGraph())
  Object.assign(store, { renderExportImage: async () => new Uint8Array([7, 7, 7]) })
  const { graph } = store
  const screen = graph.createNode('FRAME', store.state.currentPageId, {
    name: 'Trail club',
    x: 500,
    width: 800,
    height: 1200
  })
  const hero = graph.createNode('RECTANGLE', screen.id, { name: 'Hero', width: 800, height: 420 })
  const text = (words: string, y: number, visible = true) =>
    graph.createNode('TEXT', screen.id, { text: words, y, width: 100, height: 20, visible })
  text('Terms of use', 1100)
  text('Walk further together', 440)
  text('Draft note', 430, false)
  const select = (...ids: string[]) => store.select(ids)
  select(hero.id)
  const spot = selectedSpot(store)
  if (!spot) throw new Error('The hero is a spot')
  return { store, screen, hero, spot, select }
}

const write = (
  store: Parameters<typeof suggestPrompt>[0],
  spot: Spot | null,
  wanted: Partial<PromptRequest> = {}
) =>
  suggestPrompt(
    store,
    { spot, idea: '', style: 'auto', shape: '16:9', ...wanted },
    new AbortController().signal
  )

describe('the prompt Kalka writes for a spot', () => {
  test('comes from the screen around it, its nearest words first, and is bare', async () => {
    await connect()
    const { store, spot } = hikingScreen()
    expect(await write(store, spot)).toBe('Hikers on a ridge at dawn, soft light')
    const [question] = asked
    expect(question).toContain('Hero')
    expect(question).toContain('800×420')
    expect(question).toContain('Trail club')
    expect(question).toContain('data:image/png;base64,BwcH')
    expect(question.indexOf('Walk further')).toBeGreaterThan(0)
    expect(question.indexOf('Walk further')).toBeLessThan(question.indexOf('Terms of use'))
    expect(question).not.toContain('Draft note')
  })

  test('is written from the words alone by a model that sees no pictures', async () => {
    await connect({ capabilities: ['tools'] }, false)
    const { store, spot } = hikingScreen()
    await write(store, spot)
    expect(asked[0]).toContain('Walk further together')
    expect(asked[0]).not.toContain('data:image')
  })

  test('works from the base of the chosen style alone, or picks among all of them', async () => {
    await connect()
    const { store, spot } = hikingScreen()
    await write(store, spot)
    await write(store, spot, { style: 'product' })
    const [free, chosen] = asked
    expect(free).toContain('Pick the one base')
    expect(free).toContain('studio product photograph')
    expect(free).toContain('Kodak Portra 400')
    expect(chosen).toContain('studio product photograph')
    expect(chosen).toContain('softbox')
    expect(chosen).not.toContain('Kodak Portra 400')
  })

  test('develops an idea without a spot, from the words alone', async () => {
    await connect()
    const { store } = hikingScreen()
    await write(store, null, { idea: 'un phare sous la pluie', style: 'film', shape: '3:4' })
    const [question] = asked
    expect(question).toContain('un phare sous la pluie')
    expect(question).toContain('in the language of the idea')
    expect(question).toContain('3:4')
    expect(question).not.toContain('Trail club')
    expect(question).not.toContain('data:image')
  })

  test('is refused when the model writes nothing', async () => {
    await connect()
    answer = ' '
    const { store, spot } = hikingScreen()
    await expect(write(store, spot)).rejects.toThrow('wrote nothing')
  })

  test('is offered only once a model is set up', async () => {
    aiModelSettings.value = freshInstall()
    await refreshAIProviderStatus()
    expect(canSuggestPrompt()).toBe(false)
    await connect()
    expect(canSuggestPrompt()).toBe(true)
  })
})

test('a spot is one layer that shows nothing else', () => {
  const { store, screen, hero, select } = hikingScreen()
  expect(selectedSpot(store)).toMatchObject({ id: hero.id, width: 800, height: 420 })
  select(screen.id)
  expect(selectedSpot(store)).toBeNull()
  const [, words] = store.graph.getChildren(screen.id)
  select(words.id)
  expect(selectedSpot(store)).toBeNull()
  select(hero.id, words.id)
  expect(selectedSpot(store)).toBeNull()
  const empty = store.graph.createNode('FRAME', screen.id, { width: 300, height: 300 })
  select(empty.id)
  expect(selectedSpot(store)?.id).toBe(empty.id)
  select()
  expect(selectedSpot(store)).toBeNull()
})

test('the shape follows the spot', () => {
  const shapes = [
    [800, 420],
    [300, 300],
    [390, 844],
    [640, 480],
    [300, 380],
    [500, 0]
  ].map(([width, height]) => nearestShape({ width, height }))
  expect(shapes).toEqual(['16:9', '1:1', '9:16', '4:3', '3:4', '16:9'])
})
