import { expect, test } from 'bun:test'

import type { UIMessage } from 'ai'
import { ref, shallowRef } from 'vue'

import { createHistoryPersistence } from '@/app/ai/chat/history/persistence'
import type { Conversation, ConversationStore } from '@/app/ai/chat/history/types'

function said(text: string): UIMessage {
  return { id: text, role: 'user', parts: [{ type: 'text', text }] }
}

function conversation(id: string): Conversation {
  return {
    id,
    documentId: 'document',
    documentName: 'Page',
    title: '',
    titleSource: 'fallback',
    createdAt: '',
    updatedAt: '',
    profileId: null,
    backend: 'direct',
    interrupted: false,
    messages: []
  }
}

/** Saving a conversation to a disk that writes only when told to. */
function slowDisk() {
  const written: string[] = []
  const turns: (() => void)[] = []
  const store: Pick<ConversationStore, 'write' | 'select'> = {
    async write(row) {
      await new Promise<void>((resolve) => {
        turns.push(resolve)
      })
      written.push(`${row.id}: ${row.messages.map(({ message }) => message.id).join(' ')}`)
    },
    select: async () => undefined
  }
  const current = shallowRef<Conversation | null>(conversation('first'))
  let live: UIMessage[] = []
  const { flush } = createHistoryPersistence({
    store: store as ConversationStore,
    current,
    messages: shallowRef([]),
    readOnly: ref(false),
    content: () => ({ messages: live, interrupted: false }),
    saved: async () => undefined
  })
  return {
    written,
    current,
    save(...texts: string[]) {
      live = texts.map(said)
      return flush()
    },
    async write() {
      while (turns.length === 0) await Bun.sleep(0)
      turns.shift()?.()
    }
  }
}

test('a snapshot still waiting for a slow write gives way to a newer one', async () => {
  const disk = slowDisk()
  void disk.save('a')
  await Bun.sleep(0)
  void disk.save('a', 'b')
  const last = disk.save('a', 'b', 'c')
  await disk.write()
  await disk.write()
  await last
  expect(disk.written).toEqual(['first: a', 'first: a b c'])
})

test('a waiting snapshot is kept when another conversation is saved after it', async () => {
  const disk = slowDisk()
  void disk.save('a')
  await Bun.sleep(0)
  void disk.save('a', 'b')
  disk.current.value = conversation('second')
  const last = disk.save('c')
  for (let write = 0; write < 3; write++) await disk.write()
  await last
  expect(disk.written).toEqual(['first: a', 'first: a b', 'second: c'])
})
