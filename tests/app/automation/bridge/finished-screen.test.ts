import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { createAutomationCommandHandlers } from '@/app/automation/bridge/handlers'
import { createEditorStore, type EditorStore } from '@/app/editor/session/create'
import { workingMarks } from '@/app/presence/activity'

const { handleTargetCommand } = createAutomationCommandHandlers(makeFigmaFromStore)
const AGENT = { session: 'finished-screen', kind: 'mcp', client: 'claude-code' }
let store: EditorStore

beforeEach(() => {
  Object.assign(globalThis, {
    window: { innerWidth: 1024, innerHeight: 768 },
    requestAnimationFrame: () => 0
  })
  store = createEditorStore()
})

afterEach(() => {
  store.dispose()
  Reflect.deleteProperty(globalThis, 'window')
  Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
})

async function write(args: Record<string, unknown>) {
  const pageId = store.state.currentPageId
  const target = {
    store,
    documentId: 'tab-1',
    documentName: 'Document',
    pageId,
    pageName: 'Page 1'
  }
  const response = (await handleTargetCommand(target, 'tool', {
    name: 'write_html',
    args: {
      html: '<main data-kalka-name="Player" style="width:400px;height:300px"><h1>Signal</h1></main>',
      ...args
    },
    agent: AGENT
  })) as { result: Record<string, unknown> }
  return response.result
}

test('a write that finishes the screen shows it, asks for no other look and lets go of it', async () => {
  spyOn(store, 'loadCanvasKit').mockResolvedValue(null)
  const draw = spyOn(store, 'renderExportImage').mockResolvedValue(new Uint8Array([1, 2, 3]))

  const plain = await write({})
  expect(plain).not.toHaveProperty('base64')
  expect(plain.review).toContain('get_screenshot')
  expect(draw).not.toHaveBeenCalled()
  expect(workingMarks(store, store.state.currentPageId)).not.toEqual([])

  const finished = await write({ done: true })
  expect(finished).toMatchObject({ base64: 'AQID', mimeType: 'image/png' })
  expect(String(finished.layers)).toContain('Player')
  // Only the first screen, which nobody has looked at, is still named.
  const [first, second] = store.graph.getChildren(store.state.currentPageId)
  expect(finished.review).toContain(first.id)
  expect(finished.review).not.toContain(second.id)
  expect(workingMarks(store, store.state.currentPageId)).toEqual([])
})
