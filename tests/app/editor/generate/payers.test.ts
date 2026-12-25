import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { encode } from 'js-base64'

import { SceneGraph } from '@kalka/scene-graph'

import { aiModelSettings, setModelConnectionAPIKey } from '@/app/ai/models'
import { kalkaCloudAI } from '@/app/ai/providers/kalka/availability'
import { drawingKeyOrigins, drawingKeys } from '@/app/editor/drawing-services/keys'
import { generateDialog } from '@/app/editor/generate/dialog'
import { generate } from '@/app/editor/generate/generate'
import { imageModels } from '@/app/editor/generate/image-models'
import { chosenPayer, paymentOf, paymentsFor } from '@/app/editor/generate/payers'
import { svgModels } from '@/app/editor/generate/svg-models'
import { createEditorStore } from '@/app/editor/session'
import { toast } from '@/app/shell/ui'

import { fetchStub } from '#tests/helpers/fetch'

const BOAT = '<svg viewBox="0 0 40 20"><path fill="#f00" d="M0 0H40V20Z"/></svg>'
const VECTOR = 'recraft/recraft-v4.1-vector'
const [banana] = imageModels.models
const CHAT = {
  id: 'openrouter-chat',
  providerID: 'openrouter',
  credentialProfileId: 'openrouter-chat',
  customBaseURL: '',
  customAPIType: 'completions'
} as const

let requests: Request[] = []
let cookies: RequestInit['credentials'][] = []
let answer = () => Response.json({ data: [{ b64_json: encode(BOAT) }] })
let fetching = spyOn(globalThis, 'fetch')
const settings = aiModelSettings.value
beforeEach(() => {
  requests = []
  cookies = []
  chosenPayer.value = ''
  toast.toasts.value = []
  svgModels.id.value = 'recraft-v4.1-vector'
  generateDialog.prompts.value = { svg: '', image: '' }
  answer = () => Response.json({ data: [{ b64_json: encode(BOAT) }] })
  fetching = spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async (input, init) => {
      requests.push(new Request(input, init))
      cookies.push(init?.credentials)
      return answer()
    })
  )
})
afterEach(async () => {
  fetching.mockRestore()
  kalkaCloudAI.value = null
  await setModelConnectionAPIKey(CHAT.id, '')
  aiModelSettings.value = settings
  await Promise.all([drawingKeys.set('openrouter', ''), drawingKeys.set('recraft', '')])
})

function offerCredits(models: string[]) {
  const images = { models, markup: 1.5 }
  kalkaCloudAI.value = { origin: 'https://cloud.test', workspaceId: 'w1', models: [], images }
}

async function draw() {
  const store = createEditorStore(new SceneGraph())
  // The middle of the view is measured in a page, which there is none of here.
  Object.assign(store, { viewportCanvasCenter: () => ({ x: 0, y: 0 }) })
  await generate(store, 'svg', 'A boat')
  return store.graph.getChildren(store.state.currentPageId)
}
const said = () => toast.toasts.value.map(({ message }) => message)

test('credits come first where the Cloud takes them, then a key that is there', () => {
  expect(paymentOf(banana, {}).payer).toBe('openrouter')
  expect(paymentOf(banana, { openrouter: null, fal: 'drawing' }).payer).toBe('fal')
  offerCredits(['google/gemini-nano-banana-3'])
  expect(paymentsFor(banana).map(({ payer }) => payer)).toEqual(['kalka', 'openrouter', 'fal'])
  expect(paymentOf(banana, { fal: 'drawing' }).payer).toBe('kalka')
  chosenPayer.value = 'fal'
  expect(paymentOf(banana, {}).payer).toBe('fal')
  // Recraft's own models are not at fal.
  offerCredits([])
  expect(paymentOf(svgModels.model.value, { recraft: 'drawing' }).payer).toBe('recraft')
})

test('the OpenRouter key of the chat draws too, until one is given for drawing', async () => {
  aiModelSettings.value = { ...settings, connections: [...settings.connections, CHAT] }
  expect((await drawingKeyOrigins()).openrouter).toBeNull()
  await setModelConnectionAPIKey(CHAT.id, 'chat-key')
  expect((await drawingKeyOrigins()).openrouter).toBe('chat')
  expect(await draw()).toHaveLength(1)
  await drawingKeys.set('openrouter', 'drawing-key')
  expect((await drawingKeyOrigins()).openrouter).toBe('drawing')
  await draw()
  expect(requests.map(({ headers }) => headers.get('authorization'))).toEqual([
    'Bearer chat-key',
    'Bearer drawing-key'
  ])
  expect(cookies).toEqual(['omit', 'omit'])
})

test('a key given for another address is not sent to OpenRouter', async () => {
  const elsewhere = { ...CHAT, customBaseURL: 'https://proxy.test/v1' }
  aiModelSettings.value = { ...settings, connections: [elsewhere] }
  await setModelConnectionAPIKey(CHAT.id, 'proxy-key')
  expect(await drawingKeys.read('openrouter')).toBeNull()
})

test('Kalka credits pay through the Cloud, without any key', async () => {
  offerCredits([VECTOR])
  await drawingKeys.set('recraft', 'my-key')
  expect(await draw()).toHaveLength(1)
  const [asked] = requests
  expect(asked.url).toBe('https://cloud.test/api/cloud/workspaces/w1/ai/images')
  expect([asked.headers.get('x-kalka-app'), asked.headers.get('authorization')]).toEqual([
    '1',
    null
  ])
  expect(cookies).toEqual(['same-origin'])
  expect(await asked.json()).toEqual({ model: VECTOR, prompt: 'A boat' })

  answer = () => Response.json({ error: 'No AI credits left' }, { status: 402 })
  expect(await draw()).toEqual([])
  expect(said()).toEqual([expect.stringContaining('No AI credits left')])
})
