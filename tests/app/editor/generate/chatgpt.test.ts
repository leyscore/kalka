import { afterEach, describe, expect, test } from 'bun:test'

import { encode } from 'js-base64'
import * as v from 'valibot'

import { drawWithChatGPT, isChatGPTReady } from '@/app/editor/generate/chatgpt'

import { fakeDesktop } from '#tests/helpers/tauri/desktop'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

const SIGNED_IN = { account: { type: 'chatgpt', email: 'ada@example.com', planType: 'plus' } }
const PICTURE = {
  method: 'item/completed',
  params: { item: { type: 'imageGeneration', id: 'i1', result: encode('a boat'), failure: null } }
}
const DONE = { method: 'turn/completed', params: { turn: { id: 't1', error: null } } }

const Asked = v.object({
  id: v.optional(v.union([v.number(), v.string()])),
  method: v.optional(v.string()),
  params: v.optional(v.record(v.string(), v.unknown())),
  error: v.optional(v.unknown())
})
const AskedLine = v.pipe(v.string(), v.parseJson(), Asked)

/** A Codex on this computer: what it answers, and what it says once a turn starts. */
async function fakeCodex({
  account = SIGNED_IN as object,
  turn = [PICTURE, DONE] as object[]
} = {}) {
  const asked: v.InferOutput<typeof Asked>[] = []
  const answers: Record<string, object> = {
    initialize: {},
    'account/read': account,
    'config/read': { config: { mcp_servers: { mail: { command: 'mail-mcp' } } } },
    'thread/start': { thread: { id: 'th1' } },
    'turn/start': { turn: { id: 't1' } }
  }
  const say = (message: object) =>
    desktop.send({
      event: 'Stdout',
      payload: [...new TextEncoder().encode(`${JSON.stringify(message)}\n`)]
    })
  const desktop = await fakeDesktop({
    'plugin:shell|spawn': 7,
    'plugin:shell|kill': null,
    'plugin:shell|stdin_write': ({ buffer }: { buffer: number[] }) => {
      const message = v.parse(AskedLine, new TextDecoder().decode(Uint8Array.from(buffer)))
      asked.push(message)
      if (message.id === undefined || !message.method) return
      say({ id: message.id, result: answers[message.method] })
      if (message.method === 'turn/start') turn.forEach(say)
    }
  })
  const paramsOf = (method: string) => asked.find((one) => one.method === method)?.params
  return { desktop, asked, paramsOf }
}

describe('an image of the ChatGPT plan', () => {
  test('is asked of Codex, which can touch nothing, and Codex is stopped after', async () => {
    const { desktop, paramsOf } = await fakeCodex()
    const picture = await drawWithChatGPT('A boat', '16:9', 1000)

    expect(new TextDecoder().decode(picture)).toBe('a boat')
    expect(desktop.calls[0]?.args).toMatchObject({ program: 'codex', args: ['app-server'] })
    expect(desktop.commands().at(-1)).toBe('plugin:shell|kill')
    expect(paramsOf('thread/start')).toMatchObject({
      ephemeral: true,
      sandbox: 'read-only',
      approvalPolicy: 'never',
      config: { mcp_servers: { mail: { enabled: false } } }
    })
    expect(paramsOf('turn/start')).toMatchObject({
      threadId: 'th1',
      input: [{ type: 'text', text: 'A boat\n\nAspect ratio: 16:9.' }]
    })
  })

  test('that the plan has no room for says so', async () => {
    const failure = { type: 'usageLimitExceeded', limitId: 'images', resetsAt: null }
    const item = { type: 'imageGeneration', id: 'i1', result: '', failure }
    await fakeCodex({ turn: [{ method: 'item/completed', params: { item } }, DONE] })
    await expect(drawWithChatGPT('A boat', '1:1', 1000)).rejects.toThrow('reached its limit')
  })

  test('that Codex does not make tells what it said, or why its turn failed', async () => {
    const item = { type: 'agentMessage', id: 'm1', text: 'I cannot draw that.' }
    await fakeCodex({ turn: [{ method: 'item/completed', params: { item } }, DONE] })
    await expect(drawWithChatGPT('A boat', '1:1', 1000)).rejects.toThrow('I cannot draw that.')

    const turn = { id: 't1', error: { message: 'Overloaded' } }
    await fakeCodex({ turn: [{ method: 'turn/completed', params: { turn } }] })
    await expect(drawWithChatGPT('A boat', '1:1', 1000)).rejects.toThrow('Overloaded')
  })

  test('fails when Codex stops or never answers, instead of waiting', async () => {
    const { desktop } = await fakeCodex({ turn: [] })
    const drawing = drawWithChatGPT('A boat', '1:1', 1000)
    while (!desktop.commands().includes('plugin:shell|stdin_write')) await Bun.sleep(1)
    await Bun.sleep(50)
    desktop.send({ event: 'Terminated', payload: { code: 1, signal: null } })
    await expect(drawing).rejects.toThrow('exited unexpectedly')

    const silent = await fakeCodex({ turn: [] })
    await expect(drawWithChatGPT('A boat', '1:1', 50)).rejects.toThrow('timed out')
    expect(silent.desktop.commands().at(-1)).toBe('plugin:shell|kill')
  })

  test('answers no to whatever Codex asks for', async () => {
    const question = { id: 'q1', method: 'item/commandExecution/requestApproval', params: {} }
    const { asked } = await fakeCodex({ turn: [question, PICTURE] })
    await drawWithChatGPT('A boat', '1:1', 1000)
    await Bun.sleep(0)
    expect(asked).toContainEqual(expect.objectContaining({ id: 'q1', error: expect.anything() }))
  })
})

describe('the ChatGPT plan', () => {
  test('is ready once Codex is signed in with it, never with a key billed per image', async () => {
    await fakeCodex()
    expect(await isChatGPTReady()).toBe(true)
    await fakeCodex({ account: { account: { type: 'apiKey' } } })
    expect(await isChatGPTReady()).toBe(false)
    await fakeCodex({ account: { account: null } })
    expect(await isChatGPTReady()).toBe(false)
  })

  test('is not ready where Codex is not installed', async () => {
    await fakeDesktop({
      'plugin:shell|spawn': () => {
        throw new Error('spawn codex ENOENT')
      }
    })
    expect(await isChatGPTReady()).toBe(false)
  })
})
