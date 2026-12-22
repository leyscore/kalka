import 'fake-indexeddb/auto'
import { describe, expect, test } from 'bun:test'

import { createConversationStore } from '@/app/ai/chat/history/idb'
import type { Conversation } from '@/app/ai/chat/history/types'
import { createTraceStore } from '@/app/ai/chat/trace/store'
import type { RunTrace } from '@/app/ai/chat/trace/types'

const MADE = '2026-01-01T00:00:00.000Z'

/** A conversation of one message with a picture, in a document of its own. */
function conversation(fields: Partial<Conversation> = {}): Conversation {
  return {
    id: crypto.randomUUID(),
    documentId: crypto.randomUUID(),
    documentName: 'Shop',
    title: 'Draw a shop',
    titleSource: 'fallback',
    createdAt: MADE,
    updatedAt: MADE,
    profileId: null,
    backend: 'direct',
    interrupted: false,
    messages: [
      {
        message: { id: 'asked', role: 'user', parts: [{ type: 'text', text: 'For the model' }] },
        displayText: 'Draw a shop',
        attachments: [
          {
            id: 'picture',
            messageId: 'asked',
            kind: 'image',
            name: 'shop.png',
            mediaType: 'image/png',
            originalSize: { x: 1, y: 1 },
            preview: new Blob(['pixels'], { type: 'image/png' })
          }
        ]
      }
    ],
    ...fields
  }
}

/** A disk with these conversations saved on it. */
async function diskWith(...conversations: Conversation[]) {
  const store = createConversationStore()
  for (const saved of conversations) await store.write(saved)
  return {
    store,
    /** The conversations of a document, by id. */
    idsOf: async (documentId: string) => (await store.list(documentId)).map(({ id }) => id)
  }
}

test('a conversation is there the next time, with its pictures, and still the one open', async () => {
  const saved = conversation()
  const { store } = await diskWith(saved)
  await store.select(saved.documentId, saved.id)

  const later = createConversationStore()
  expect((await later.list(saved.documentId)).map(({ id }) => id)).toEqual([saved.id])
  expect(await later.getSelected(saved.documentId)).toBe(saved.id)
  const [read] = (await later.read(saved.id))?.messages ?? []
  expect(read).toMatchObject({ message: saved.messages[0].message, displayText: 'Draw a shop' })
  expect(await read.attachments[0].preview.text()).toBe('pixels')
})

describe('a name that the person gives', () => {
  test.each(['fallback', 'manual'] as const)(
    'is kept if an older copy, with its %s title, is saved after it',
    async (titleSource) => {
      const saved = conversation({ titleSource })
      const { store } = await diskWith(saved)
      await store.rename(saved.id, '  My shop  ')
      await store.write(saved)
      expect(await store.read(saved.id)).toMatchObject({ title: 'My shop', titleSource: 'manual' })
    }
  )
})

test('a conversation is never the one open in a document that is not its own', async () => {
  const saved = conversation()
  const { store } = await diskWith(saved)
  await expect(store.select('another', saved.id)).rejects.toThrow('different document')
  expect(await store.getSelected('another')).toBeNull()
})

test('a document saved to a file keeps its conversations, even those saved late', async () => {
  const first = conversation()
  const { documentId } = first
  const open = conversation({ documentId })
  const { store, idsOf } = await diskWith(first, open)
  await store.select(documentId, open.id)

  const file = `file:${crypto.randomUUID()}`
  await store.reassignDocument(documentId, file, 'Shop on disk')
  await store.write(first)
  expect(await idsOf(documentId)).toEqual([])
  expect(await store.getSelected(documentId)).toBeNull()
  expect((await idsOf(file)).toSorted()).toEqual([first.id, open.id].toSorted())
  expect((await store.list(file)).map(({ documentName }) => documentName)).toEqual([
    'Shop on disk',
    'Shop on disk'
  ])
  expect(await store.getSelected(file)).toBe(open.id)
})

describe('a conversation that is deleted', () => {
  test('is gone for good, and is no longer the one open; the others stay', async () => {
    const deleted = conversation()
    const { documentId } = deleted
    const other = conversation({ documentId })
    const { store, idsOf } = await diskWith(deleted, other)
    await store.select(documentId, deleted.id)
    await store.remove(deleted.id)
    // Another window may still have it.
    await expect(createConversationStore().write(deleted)).rejects.toThrow('deleted')
    expect(await store.read(deleted.id)).toBeNull()
    expect(await store.getSelected(documentId)).toBeNull()
    expect(await idsOf(documentId)).toEqual([other.id])
  })

  test('takes along the record of its runs, even of one that ends after it', async () => {
    const saved = conversation()
    const { store } = await diskWith(saved)
    const traces = createTraceStore()
    const run = (runId: string, minute: number): RunTrace => ({
      runId,
      conversationId: saved.id,
      startedAt: `2026-01-01T00:0${minute}:00.000Z`,
      model: { provider: 'openai', id: 'test' },
      settings: { maxOutputTokens: 100, maxSteps: 5, thinking: 'default', cache: false },
      instructions: 'sha256:instructions',
      input: { through: 'asked', messages: 1 },
      steps: [],
      outcome: 'completed'
    })
    const runs = async () => (await traces.listRuns(saved.id)).map(({ runId }) => runId)
    const text = { kind: 'instructions', text: 'Design well.' } as const
    await traces.putAsset('sha256:instructions', text)
    expect(await traces.getAsset('sha256:instructions')).toEqual(text)
    await traces.putRun(run('second', 2))
    await traces.putRun(run('first', 1))
    expect(await runs()).toEqual(['first', 'second'])

    await store.remove(saved.id)
    await traces.putRun(run('late', 3))
    expect(await runs()).toEqual([])
  })
})
