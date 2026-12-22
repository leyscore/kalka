import { afterEach, expect, spyOn, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { openDemoDocument } from '@/app/demo/document'
import { createEditorStore } from '@/app/editor/session'
import { appPreferences } from '@/app/settings/preferences/store'

import { fetchStub } from '#tests/helpers/fetch'

const cleanUp: (() => void)[] = []
afterEach(() => {
  for (const undo of cleanUp.splice(0)) undo()
})

/** A blank tab asked for the demo, which the server answers after `meanwhile`. */
function askedForDemo(status = 200) {
  const store = createEditorStore()
  const opened = spyOn(store, 'openKalkaFile').mockResolvedValue(undefined)
  const wait = { meanwhile: () => undefined as unknown }
  const fetched = spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async () => {
      wait.meanwhile()
      return new Response('demo', { status })
    })
  )
  cleanUp.push(
    () => fetched.mockRestore(),
    () => store.dispose()
  )
  return { store, wait, files: () => opened.mock.calls.map(([file]) => file.name) }
}

test('the demo opens in a tab that is blank', async () => {
  const { store, files } = askedForDemo()
  await openDemoDocument(store)
  expect(files()).toEqual(['Demo.kalka'])
})

test('the demo leaves alone a tab used while it was on its way', async () => {
  const drawn = askedForDemo()
  drawn.wait.meanwhile = () =>
    drawn.store.graph.createNode('FRAME', drawn.store.state.currentPageId)
  await openDemoDocument(drawn.store)
  const opened = askedForDemo()
  opened.wait.meanwhile = () => opened.store.replaceGraph(new SceneGraph())
  await openDemoDocument(opened.store)
  expect([drawn.files(), opened.files()]).toEqual([[], []])
})

test('design checks do not mark the demo, but the document after it', async () => {
  const { designCheck } = appPreferences.value
  const before = designCheck.showOnCanvas
  cleanUp.push(() => (designCheck.showOnCanvas = before))
  designCheck.showOnCanvas = true
  const { store } = askedForDemo()
  await openDemoDocument(store)
  expect(store.designCheck.enabled.value).toBe(false)
  store.replaceGraph(new SceneGraph())
  expect(store.designCheck.enabled.value).toBe(true)
})

test('a demo that is not there says so', async () => {
  const { store, files } = askedForDemo(404)
  await expect(openDemoDocument(store)).rejects.toThrow('The demo document is unavailable (404)')
  expect(files()).toEqual([])
})
