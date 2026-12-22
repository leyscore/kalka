import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import type { UIMessage } from 'ai'
import { shallowRef } from 'vue'

import { AgentSetupError } from '@/app/ai/agents/readiness'
import type { SubmissionProblem } from '@/app/ai/chat/submission/errors'
import type { ChatInstance, ChatSubmission } from '@/app/ai/chat/submission/types'
import { useChatSubmission } from '@/app/ai/chat/submission/use'
import type { EditorStore } from '@/app/editor/active-store'

import { asDouble } from '#tests/helpers/doubles'

/** What the composer hands over: "Draw a card", with nothing attached unless a test says so. */
function draft(attached: Partial<ChatSubmission> = {}): ChatSubmission {
  const text = 'Draw a card'
  return { displayText: text, modelText: text, images: [], nodes: [], ...attached }
}

const picture = (content = 'png') => ({
  file: new File([content], 'card.png'),
  previewURL: 'blob:card'
})

/** An idle chat that takes requests and never answers. */
class SilentChat implements ChatInstance {
  readonly status = 'ready'
  messages: UIMessage[] = []
  constructor(readonly sendMessage: () => Promise<void> = async () => undefined) {}
  regenerate = async () => undefined
  stop = async () => undefined
}

/** A composer over `ensureChat`; the document it stands in is empty and cannot be read. */
function composer(ensureChat: () => Promise<ChatInstance | null>) {
  const problems: SubmissionProblem[] = []
  const { submit } = useChatSubmission({
    chat: shallowRef<ChatInstance | null>(null),
    ensureChat,
    getEditor: () => asDouble<EditorStore>({}),
    clearFailure: () => undefined,
    report: (problem) => problems.push(problem)
  })
  return { submit, problems }
}

let released: ReturnType<typeof spyOn<typeof URL, 'revokeObjectURL'>>
beforeEach(() => {
  released = spyOn(URL, 'revokeObjectURL')
})
afterEach(() => {
  released.mockRestore()
})

describe('a message the chat never gets goes back to the composer', () => {
  test('when no chat can be asked', async () => {
    const { submit, problems } = composer(async () => null)
    expect(await submit(draft())).toBe(false)
    expect(problems).toEqual([])
  })

  test('when the agent has something to set up, which is named', async () => {
    const { submit, problems } = composer(async () => {
      throw new AgentSetupError('mcp-outdated')
    })
    expect(await submit(draft())).toBe(false)
    expect(problems).toEqual(['mcp-outdated'])
  })

  test('with its previews still alive', async () => {
    const { submit, problems } = composer(async () => null)
    expect(await submit(draft({ images: [picture()] }))).toBe(false)
    expect(problems).toEqual(['request-failed'])
    expect(released).not.toHaveBeenCalled()
  })

  test('when a layer it names cannot be read', async () => {
    const chat = new SilentChat()
    const { submit } = composer(async () => chat)
    const layer = { id: '1:2', name: 'Card', type: 'FRAME' as const }
    expect(await submit(draft({ nodes: [layer] }))).toBe(false)
    expect(chat.messages).toEqual([])
  })

  test('when its images cannot be prepared', async () => {
    const chat = new SilentChat()
    const { submit } = composer(async () => chat)
    expect(await submit(draft({ images: [picture('not an image')] }))).toBe(false)
    expect(chat.messages).toEqual([])
    expect(released).not.toHaveBeenCalled()
  })
})

test('a request that fails once the chat has it is the chat’s to show', async () => {
  const chat = new SilentChat(() => Promise.reject(new Error('Request failed')))
  const { submit, problems } = composer(async () => chat)
  expect(await submit(draft())).toBe(true)
  expect(problems).toEqual([])
})
