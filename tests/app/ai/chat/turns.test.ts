import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import type { UIMessage } from 'ai'
import { ref, shallowRef, type Ref } from 'vue'

import { UNDONE_CALLS_CONTEXT_MARKER } from '@/app/ai/chat/context'
import { snapshotMessages } from '@/app/ai/chat/history/messages'
import { undoOf } from '@/app/ai/chat/metadata'
import { changePreviewSize } from '@/app/ai/chat/preferences'
import type { ChatInstance } from '@/app/ai/chat/submission/types'
import { useChatSubmission } from '@/app/ai/chat/submission/use'
import { clearTurns, revertTurn, turnEdits, undoToReport } from '@/app/ai/chat/turns'
import { endRun, startRun } from '@/app/ai/tools'

import { expectDefined } from '#tests/helpers/assert'
import { openAgentDocument, type AgentDocument } from '#tests/helpers/chat/agent-document'

const HEIGHT = 60
const FIRST_WIDTH = 100
/** What the agent makes the card, one reply after the other. */
const REPLY_WIDTHS = [200, 300, 400]

let document: AgentDocument
let cardId: string

beforeEach(() => {
  document = openAgentDocument()
  changePreviewSize.value = 'off'
  const { graph, state } = document.store
  const size = { width: FIRST_WIDTH, height: HEIGHT }
  cardId = graph.createNode('FRAME', state.currentPageId, { name: 'Card', ...size }).id
})

afterEach(() => {
  clearTurns()
  document.close()
})

const cardWidth = () => document.store.graph.getNode(cardId)?.width
const undoInEditor = () => document.store.undoAction()
const redoInEditor = () => document.store.redoAction()
const editByHand = () =>
  document.store.pushUndoEntry({
    label: 'User edit',
    forward: () => undefined,
    inverse: () => undefined
  })

/**
 * Stands in for the AI SDK's chat. Every reply widens the card to its next width, does `more`,
 * and says it is done. As in the real one the messages are deeply reactive, a new request takes
 * the place of the one it names, and asking again drops the reply but keeps the request.
 */
class WideningChat implements ChatInstance {
  readonly status = 'ready'
  readonly #messages = ref<unknown>([]) as Ref<UIMessage[]>
  /** The next request fails before any answer, as with a bad key or no network. */
  refuseNext = false
  #replies = 0

  constructor(private readonly more?: () => Promise<unknown>) {}

  get messages(): UIMessage[] {
    return this.#messages.value
  }

  set messages(messages: UIMessage[]) {
    this.#messages.value = messages
  }

  sendMessage = async (message?: { messageId?: string; text?: string }): Promise<void> => {
    const id = message?.messageId ?? `request-${this.#replies}`
    const replaced = this.messages.findIndex((known) => known.id === id)
    const earlier = replaced === -1 ? this.messages : this.messages.slice(0, replaced)
    const text = message?.text ?? ''
    this.messages = [...earlier, { id, role: 'user', parts: [{ type: 'text', text }] }]
    await this.#reply()
  }

  regenerate = async ({ messageId }: { messageId?: string } = {}): Promise<void> => {
    const at = this.messages.findIndex((message) => message.id === messageId)
    const again = expectDefined(this.messages[at], `message ${messageId}`)
    this.messages = this.messages.slice(0, again.role === 'user' ? at + 1 : at)
    await this.#reply()
  }

  stop = async (): Promise<void> => undefined

  async #reply(): Promise<void> {
    if (this.refuseNext) {
      this.refuseNext = false
      throw new Error('Request failed')
    }
    startRun(document.store, 10)
    const width = REPLY_WIDTHS[this.#replies++]
    const size = { id: cardId, width, height: HEIGHT }
    await document.runTool('node_resize', size, `resize-${this.#replies}`)
    await this.more?.()
    const id = `reply-${this.#replies}`
    const answer: UIMessage = { id, role: 'assistant', parts: [{ type: 'text', text: 'Done' }] }
    this.messages = [...this.messages, answer]
  }

  /** The conversation as message IDs. */
  get ids(): string[] {
    return this.messages.map(({ id }) => id)
  }

  /** What the model read last. */
  get lastRequest(): string {
    const request = this.messages.findLast(({ role }) => role === 'user')
    const [part] = request?.parts ?? []
    return part?.type === 'text' ? part.text : ''
  }

  /** The calls a reply's message keeps as undone. */
  undone(reply: string): readonly string[] | undefined {
    const message = this.messages.find(({ id }) => id === reply)
    return message && undoOf(message)?.undone
  }
}

interface Conversation {
  chat: WideningChat
  /** The chat in the panel, for a test that swaps it. */
  shown?: Ref<ChatInstance | null>
  ensureChat?: () => Promise<ChatInstance | null>
}

/** What the chat panel can do with a conversation, asking in plain words. */
function talk({ chat, shown, ensureChat = async () => chat }: Conversation) {
  const { submit, ...actions } = useChatSubmission({
    chat: shown ?? shallowRef<ChatInstance | null>(chat),
    ensureChat,
    getEditor: () => document.store,
    clearFailure: () => undefined,
    report: () => undefined,
    // The history copies the messages at once, so one that cannot be copied fails here too.
    async flush() {
      snapshotMessages(chat.messages)
    }
  })
  const ask = (text: string) =>
    submit({ modelText: text, displayText: text, images: [], nodes: [] })
  return { ask, ...actions }
}

/** A conversation whose replies also do `more` than widen the card. */
function converse(more?: () => Promise<unknown>) {
  const chat = new WideningChat(more)
  return { chat, ...talk({ chat }) }
}

const fadeCard = () => document.runTool('set_opacity', { id: cardId, value: 0.5 }, 'fade')

describe('taking a reply back', () => {
  test('works while its edits are the last ones made, and can itself be taken back', async () => {
    const { ask } = converse()
    await ask('Wider')
    expect(cardWidth()).toBe(200)
    const applied = { count: 1, undone: 0, revertable: true, restorable: false }
    expect(turnEdits('reply-1')).toEqual(applied)

    expect(revertTurn('reply-1')).toBe(true)

    expect(cardWidth()).toBe(FIRST_WIDTH)
    const reverted = { count: 1, undone: 1, revertable: false, restorable: true }
    expect(turnEdits('reply-1')).toEqual(reverted)
  })

  test('still works when the agent ended by framing its work', async () => {
    const { ask } = converse(() => document.runTool('viewport_zoom_to_fit', {}))
    await ask('Wider')

    expect(turnEdits('reply-1')?.revertable).toBe(true)
    expect(revertTurn('reply-1')).toBe(true)
    expect(cardWidth()).toBe(FIRST_WIDTH)
  })

  test("is refused once the user edited, so it never undoes the user's work", async () => {
    const { ask } = converse()
    await ask('Wider')
    editByHand()

    const closed = { count: 1, undone: 0, revertable: false, restorable: false }
    expect(turnEdits('reply-1')).toEqual(closed)
    expect(revertTurn('reply-1')).toBe(false)
    expect(cardWidth()).toBe(200)
  })

  test('restoring it applies its edits again and clears their marks', async () => {
    const { chat, ask, revert, restore } = converse()
    await ask('Wider')
    await revert('reply-1')
    await restore('reply-1')

    expect(cardWidth()).toBe(200)
    expect(chat.undone('reply-1')).toEqual([])
    const applied = { count: 1, undone: 0, revertable: true, restorable: false }
    expect(turnEdits('reply-1')).toEqual(applied)
  })

  test('it cannot be restored over an edit made since, and stays marked undone', async () => {
    const { chat, ask, restore } = converse()
    await ask('Wider')
    undoInEditor()
    editByHand()

    expect(turnEdits('reply-1')?.restorable).toBe(false)
    await restore('reply-1')
    expect(cardWidth()).toBe(FIRST_WIDTH)
    expect(chat.undone('reply-1')).toEqual(['resize-1'])
  })
})

describe('asking again', () => {
  // Both start from the card as it was before the reply, so one undo brings it back.
  const expectFreshReply = () => {
    expect(cardWidth()).toBe(300)
    undoInEditor()
    expect(cardWidth()).toBe(FIRST_WIDTH)
  }

  test('for another reply undoes the last one first', async () => {
    const { chat, ask, regenerate } = converse()
    await ask('Wider')
    await regenerate()

    expectFreshReply()
    expect(chat.ids).toEqual(['request-0', 'reply-2'])
  })

  test('in other words undoes the old reply and replaces the request', async () => {
    const { chat, ask, resend } = converse()
    await ask('Wider')
    await resend('request-0', 'Much wider')

    expectFreshReply()
    expect(chat.ids).toEqual(['request-0', 'reply-2'])
  })

  test('for a request that got no reply leaves the reply before it alone', async () => {
    const { chat, ask, regenerate } = converse()
    await ask('Wider')
    chat.refuseNext = true
    await ask('Wider still')
    expect(chat.ids).toEqual(['request-0', 'reply-1', 'request-1'])

    await regenerate()

    expect(chat.ids).toEqual(['request-0', 'reply-1', 'request-1', 'reply-2'])
    expect(cardWidth()).toBe(300)
    undoInEditor()
    expect(cardWidth()).toBe(200)
  })

  test('after the key changed goes through the chat made with the new one', async () => {
    const chat = new WideningChat()
    const withNewKey = new WideningChat()
    const shown = shallowRef<ChatInstance | null>(chat)
    let usable = chat
    const { ask, regenerate } = talk({ chat, shown, ensureChat: async () => usable })
    chat.refuseNext = true
    await ask('Wider')
    withNewKey.messages = chat.messages
    usable = withNewKey

    await regenerate()

    expect(shown.value).toBe(withNewKey)
    expect(withNewKey.ids).toEqual(['request-0', 'reply-1'])
    expect(cardWidth()).toBe(200)
  })

  test('gives way when another tab shows its chat meanwhile', async () => {
    const chat = new WideningChat()
    const inOtherTab = new WideningChat()
    const shown = shallowRef<ChatInstance | null>(chat)
    const { ask, regenerate } = talk({
      chat,
      shown,
      async ensureChat() {
        shown.value = inOtherTab
        return chat
      }
    })
    chat.refuseNext = true
    await ask('Wider')
    shown.value = chat

    await regenerate()

    expect(shown.value).toBe(inOtherTab)
    expect(chat.ids).toEqual(['request-0'])
    expect(inOtherTab.ids).toEqual([])
    expect(cardWidth()).toBe(FIRST_WIDTH)
  })
})

describe('telling the model what was undone', () => {
  test('an undo in the editor marks the call and is told with the next request only', async () => {
    const { chat, ask } = converse()
    await ask('Wider')
    undoInEditor()
    expect(cardWidth()).toBe(FIRST_WIDTH)
    expect(chat.undone('reply-1')).toEqual(['resize-1'])

    await ask('Try again')
    expect(chat.lastRequest).toStartWith('Try again')
    expect(chat.lastRequest).toContain(UNDONE_CALLS_CONTEXT_MARKER)
    expect(chat.lastRequest).toContain('- node_resize (resize-1)')

    await ask('And once more')
    expect(chat.lastRequest).not.toContain(UNDONE_CALLS_CONTEXT_MARKER)
  })

  test('only the undone part of a reply is told, and either part can be changed back', async () => {
    const { chat, ask } = converse(fadeCard)
    await ask('Wider and fainter')
    undoInEditor()

    expect(chat.undone('reply-1')).toEqual(['fade'])
    const half = { count: 2, undone: 1, revertable: true, restorable: true }
    expect(turnEdits('reply-1')).toEqual(half)
    await ask('Keep the width')
    expect(chat.lastRequest).toContain('- set_opacity (fade)')
    expect(chat.lastRequest).not.toContain('node_resize')
  })

  test('nothing is told of an edit redone before the next request', async () => {
    const { chat, ask, revert } = converse()
    await ask('Wider')
    await revert('reply-1')
    redoInEditor()

    expect(cardWidth()).toBe(200)
    expect(chat.undone('reply-1')).toEqual([])
    expect(turnEdits('reply-1')?.revertable).toBe(true)
    await ask('Next')
    expect(chat.lastRequest).not.toContain(UNDONE_CALLS_CONTEXT_MARKER)
  })

  test('a request sent again tells once more what it told the first time', async () => {
    const { chat, ask, revert, resend } = converse()
    await ask('Wider')
    await revert('reply-1')
    await ask('Taller')

    await resend(chat.ids[2] ?? '', 'Much taller')

    expect(chat.lastRequest).toStartWith('Much taller')
    expect(chat.lastRequest).toContain('- node_resize (resize-1)')
  })

  test('an undone edit the model knows of is told again once it applies again', () => {
    const resize = { tool: 'node_resize', toolCallId: 'resize' }
    const fade = { tool: 'set_opacity', toolCallId: 'fade' }
    const reported = { undone: ['resize'], in: 'request' }
    const undo = { edits: [resize, fade], undone: ['fade'], reported }
    const reply: UIMessage = { id: 'reply', role: 'assistant', parts: [], metadata: { undo } }
    const request: UIMessage = { id: 'request', role: 'user', parts: [] }

    const calls = { undone: [fade], redone: [resize] }
    expect(undoToReport([reply, request])).toEqual([
      { messageId: 'reply', undone: ['fade'], calls }
    ])
    // Had the request that told it gone, the model would not know of the undo at all.
    expect(undoToReport([reply])[0]?.calls.redone).toEqual([])
  })

  test('an undo while the agent works is told once with its next tool result', async () => {
    const { store, runTool } = document
    const look = () => runTool('get_node', { id: cardId })
    startRun(store, 10)
    await runTool('node_resize', { id: cardId, width: 200, height: HEIGHT }, 'resize')
    undoInEditor()

    const told = { undoNote: expect.stringContaining('- node_resize (resize)') }
    expect(await look()).toMatchObject(told)
    expect(await look()).not.toHaveProperty('undoNote')

    redoInEditor()
    const toldRedo = { undoNote: expect.stringContaining('The user redid') }
    expect(await look()).toMatchObject(toldRedo)
    endRun(store)
  })

  test('what the agent was told while it worked is not told again', async () => {
    const { chat, ask } = converse(async () => {
      undoInEditor()
      await document.runTool('get_node', { id: cardId })
    })
    await ask('Wider')
    expect(chat.undone('reply-1')).toEqual(['resize-1'])

    await ask('Next')
    expect(chat.lastRequest).not.toContain(UNDONE_CALLS_CONTEXT_MARKER)
  })
})
