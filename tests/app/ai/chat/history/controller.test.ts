import 'fake-indexeddb/auto'
import { describe, expect, test } from 'bun:test'

import type { UIMessage } from 'ai'
import { reactive } from 'vue'

import { createConversationHistory } from '@/app/ai/chat/history/controller'
import type { ChatDocumentEditor } from '@/app/ai/chat/history/document'
import { createConversationStore } from '@/app/ai/chat/history/idb'
import type { HistoryChat } from '@/app/ai/chat/history/types'

import { expectDefined } from '#tests/helpers/assert'

/** An untitled document, known by the id under which it would be recovered. */
function untitled(recoveryId = crypto.randomUUID()): ChatDocumentEditor {
  return {
    state: { documentName: 'Untitled' },
    getRecoveryId: () => recoveryId,
    getSourceIdentity: () => ({ path: null, handle: null }),
    getDocumentFilePath: () => null,
    getStorageBinding: () => null
  }
}

/** The conversations of the app, on a disk that can be full. `chat` is what the model answers in. */
function openHistory(chat: () => Promise<HistoryChat | null> = async () => null) {
  const store = createConversationStore()
  const app = { editor: untitled(), diskIsFull: false }
  const history = createConversationHistory(
    {
      getEditor: () => app.editor,
      ensureChat: chat,
      resetChat: async () => undefined,
      answerer: () => ({ backend: 'direct', profileId: null })
    },
    {
      ...store,
      async write(row) {
        if (app.diskIsFull) throw new DOMException('The disk is full', 'QuotaExceededError')
        await store.write(row)
      }
    }
  )
  const open = () => expectDefined(history.current.value, 'the open conversation')
  return { app, store, history, open }
}

const said = (id: string): UIMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text: 'Hello' }]
})
const chatOf = (messages: UIMessage[] = []) => ({
  messages,
  status: 'ready' as const,
  stop: async () => undefined
})

test('drafts that nobody wrote in are not saved', async () => {
  const { history, store, open } = openHistory()
  await history.initialize()
  for (let draft = 0; draft < 2; draft++) await history.newChat()
  const { documentId } = open()
  expect(await store.list(documentId)).toEqual([])
  expect(await store.getSelected(documentId)).toBeNull()
})

test('a conversation that cannot be saved stays open until it can', async () => {
  const chat = reactive<object>(chatOf()) as ReturnType<typeof chatOf>
  const { app, history, store, open } = openHistory(async () => chat)
  await history.ensureChat()
  const { id } = open()
  chat.messages = [said('only here')]
  app.diskIsFull = true
  await expect(history.newChat()).rejects.toThrow('The disk is full')
  expect(open().id).toBe(id)
  expect(history.messages.value.map((message) => message.id)).toEqual(['only here'])
  expect(history.storageError.value).toBe(true)

  app.diskIsFull = false
  await history.newChat()
  expect(open().id).not.toBe(id)
  expect(history.storageError.value).toBe(false)
  expect((await store.read(id))?.messages).toMatchObject([{ message: { id: 'only here' } }])
})

test('of many conversations opened in a row, the last one stays, and none is lost', async () => {
  const { history, store, open } = openHistory()
  await history.initialize()
  const ids: string[] = []
  for (const name of ['One', 'Other']) {
    if (ids.length > 0) await history.newChat()
    ids.push(open().id)
    await history.rename(open().id, name)
  }
  await Promise.all(Array.from({ length: 20 }, (_, turn) => history.open(ids[turn % 2])))
  expect(open().id).toBe(ids[1])
  expect(history.busy.value).toBe(false)
  expect(await store.getSelected(open().documentId)).toBe(ids[1])
  expect((await store.read(ids[0]))?.title).toBe('One')
})

describe('when another document takes the place of the one that is open', () => {
  test('a recovered one shows its own conversation, and the first keeps its own', async () => {
    const { app, history, store, open } = openHistory()
    await history.initialize()
    await history.rename(open().id, 'Before')
    const before = open()

    const recoveryId = crypto.randomUUID()
    const documentId = `recovery:${recoveryId}`
    const recovered = { ...before, id: crypto.randomUUID(), documentId, title: 'Recovered' }
    await store.write({ ...recovered, titleSource: 'manual' })
    await store.select(documentId, recovered.id)
    app.editor.getRecoveryId = () => recoveryId
    await history.initialize()
    expect(open()).toMatchObject({ id: recovered.id, title: 'Recovered' })
    expect((await store.read(before.id))?.documentId).toBe(before.documentId)
  })

  test('a chat on its way to the first is stopped', async () => {
    const asked = Promise.withResolvers<null>()
    const answer = Promise.withResolvers<HistoryChat>()
    const { app, history } = openHistory(() => {
      asked.resolve(null)
      return answer.promise
    })
    const connecting = history.ensureChat()
    await asked.promise
    app.editor = untitled()
    let stops = 0
    answer.resolve({
      ...chatOf(),
      stop: async () => {
        stops++
      }
    })
    expect(await connecting).toBeNull()
    expect(stops).toBe(1)
  })
})
