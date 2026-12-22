import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import type { SkiaRenderer } from '@kalka/core/canvas'
import { initCanvasKit } from '@kalka/core/io'
import { SceneGraph, type Fill } from '@kalka/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import { canVectorizeImageNode, vectorizeImageNode } from '@/app/editor/vectorize'
import { vectorizerKeys } from '@/app/editor/vectorize/keys'
import { createDeferred } from '@/app/runtime/deferred'
import { settingsOpen } from '@/app/settings/open'
import { toast } from '@/app/shell/ui'

import { getNodeOrThrow } from '#tests/helpers/assert'
import { asDouble } from '#tests/helpers/doubles'
import { fetchStub } from '#tests/helpers/fetch'

const DOT = Uint8Array.fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
)
const PICTURE: Fill = {
  type: 'IMAGE',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  imageHash: 'dot',
  imageScaleMode: 'FILL'
}
const DRAWING =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path fill="#f00" d="M0 0H10V10Z"/></svg>'

const said = () => toast.toasts.value.map(({ message }) => message)
let fetching = spyOn(globalThis, 'fetch')

beforeEach(async () => {
  toast.toasts.value = []
  settingsOpen.value = false
  await vectorizerKeys.set('recraft', 'my-key')
})
afterEach(async () => {
  fetching.mockRestore()
  await vectorizerKeys.set('recraft', '')
})

/** Answers the first request with where the drawing is, and the second with the drawing. */
function serve(first: () => Promise<Response>): void {
  const answers = [first, async () => new Response(DRAWING)]
  fetching = spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async () => {
      const answer = answers.shift()
      if (!answer) throw new TypeError('Failed to fetch')
      return answer()
    })
  )
}
const found = () => Response.json({ image: { url: 'https://cdn.recraft.ai/1.svg' } })

async function documentWithPicture() {
  const store = createEditorStore(new SceneGraph())
  const page = store.state.currentPageId
  const { id } = store.graph.createNode('RECTANGLE', page, {
    width: 40,
    height: 40,
    fills: [PICTURE]
  })
  store.graph.images.set('dot', DOT)
  store.select([id])
  const renderer = asDouble<SkiaRenderer>({ ck: await initCanvasKit() })
  Object.assign(store, { loadCanvasKit: async () => renderer })
  Object.defineProperty(store, 'renderer', { value: renderer })
  const typeNow = () => store.graph.getChildren(page).map(({ type }) => type)
  return { store, id, page, typeNow }
}

test('only one layer that is nothing but a picture can be vectorized', async () => {
  const { store, id, page } = await documentWithPicture()
  expect(canVectorizeImageNode(store)).toBe(true)

  const other = store.graph.createNode('RECTANGLE', page, { fills: [PICTURE] }).id
  store.select([id, other])
  expect(canVectorizeImageNode(store)).toBe(false)

  store.select([other])
  store.graph.updateNode(other, { fills: [PICTURE, PICTURE] })
  expect(canVectorizeImageNode(store)).toBe(false)
  store.select([])
  expect(canVectorizeImageNode(store)).toBe(false)
})

test('the picture gives way to the drawing, one at a time in a document', async () => {
  const { store, id, typeNow } = await documentWithPicture()
  const asked = createDeferred<Response>()
  serve(() => asked.promise)
  const working = vectorizeImageNode(store, id)
  expect(canVectorizeImageNode(store)).toBe(false)
  await vectorizeImageNode(store, id)
  asked.resolve(found())
  await working
  expect(said()).toEqual(['Image converted to vectors.'])
  expect(typeNow()).toEqual(['FRAME'])
  expect(fetching).toHaveBeenCalledTimes(2)
})

test('a picture that changed meanwhile stays', async () => {
  const { store, id, typeNow } = await documentWithPicture()
  serve(async () => {
    store.graph.updateNode(id, { fills: [{ ...PICTURE, imageHash: 'other' }] })
    return found()
  })
  await vectorizeImageNode(store, id)
  expect(said()).toEqual([expect.stringContaining('The image changed')])
  expect(typeNow()).toEqual(['RECTANGLE'])
  expect(getNodeOrThrow(store.graph, id).fills[0].imageHash).toBe('other')
})

test('a key that is missing or refused opens the settings to give one', async () => {
  const { store, id } = await documentWithPicture()
  serve(async () => new Response('', { status: 401 }))
  await vectorizeImageNode(store, id)
  expect(said()).toEqual([expect.stringContaining('Recraft API key was rejected')])
  expect(settingsOpen.value).toBe(true)

  settingsOpen.value = false
  await vectorizerKeys.set('recraft', '')
  await vectorizeImageNode(store, id)
  expect(said()).toEqual([expect.stringContaining('Add a Recraft API key')])
  expect(settingsOpen.value).toBe(true)
  expect(fetching).toHaveBeenCalledTimes(1)
})
