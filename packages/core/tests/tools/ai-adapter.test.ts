import { describe, expect, test } from 'bun:test'

import { toolModelMessageSchema } from 'ai'
import { isFunction } from 'es-toolkit'
import * as v from 'valibot'

import { FigmaAPI } from '@kalka/core/figma-api'
import { defineTool, toolsToAI, type ToolLogEntry } from '@kalka/core/tools'
import { SceneGraph } from '@kalka/scene-graph'

const Adapted = v.object({
  probe: v.object({
    execute:
      v.custom<(input: object, call: { toolCallId: string }) => Promise<unknown>>(isFunction),
    toModelOutput: v.custom<(result: { output: unknown }) => unknown>(isFunction)
  })
})

/** A tool that does this, as the AI SDK would be given it, and what it writes in the log. */
function adapted(execute: () => unknown) {
  const probe = defineTool({
    name: 'probe',
    description: 'Does what a test wants',
    execution: { kind: 'sync', mutation: 'none' },
    input: v.strictObject({}),
    execute
  })
  const log: ToolLogEntry[] = []
  const figma = new FigmaAPI(new SceneGraph())
  // The SDK's own `tool` gives back what it is given.
  const sdk = { tool: (definition: unknown) => definition } as Parameters<typeof toolsToAI>[2]
  const options = { getFigma: () => figma, onToolLog: (entry: ToolLogEntry) => log.push(entry) }
  return { ...v.parse(Adapted, toolsToAI([probe], options, sdk)).probe, log }
}

/** What the model is told when a tool answers this. */
const told = (output: unknown) => adapted(() => output).toModelOutput({ output })

const PNG = { mimeType: 'image/png', base64: 'cG5n' }
const WEBP = { mimeType: 'image/webp', base64: 'd2VicA==' }
const PDF = { mimeType: 'application/pdf', base64: 'cGRm' }
const words = (text: string) => ({ type: 'text', text })
const file = ({ mimeType, base64 }: typeof PNG) => ({
  type: 'file',
  mediaType: mimeType,
  data: { type: 'data', data: base64 }
})

describe('the model is given', () => {
  test('a picture to look at, and the rest of the answer in words', () => {
    expect(told({ ...PNG, width: 40 })).toEqual({
      type: 'content',
      value: [words('{"width":40}'), file(PNG)]
    })
  })

  test('every picture of an answer, but nothing that is not one', () => {
    expect(told({ ...PNG, images: [WEBP, PDF], caption: 'Before and after' })).toEqual({
      type: 'content',
      value: [words('{"caption":"Before and after"}'), file(PNG), file(WEBP)]
    })
  })

  test('any other answer as it is', () => {
    expect(told(PDF)).toEqual({ type: 'json', value: PDF })
  })

  test.each([PNG, { ...PNG, width: 40 }, { ...PNG, images: [PNG] }, PDF])(
    'what the SDK takes as the answer of a tool: %p',
    (output) => {
      const answer = {
        type: 'tool-result',
        toolCallId: '1',
        toolName: 'probe',
        output: told(output)
      }
      const { success } = toolModelMessageSchema.safeParse({ role: 'tool', content: [answer] })
      expect(success).toBeTrue()
    }
  )
})

describe('the log of the tools has', () => {
  const call = async (execute: () => unknown) => {
    const { execute: run, log } = adapted(execute)
    const answer = await run({}, { toolCallId: '1' })
    expect(log).toHaveLength(1)
    return { answer, entry: log[0] }
  }

  test('the error that a tool threw, of which the model gets the message', async () => {
    const cause = new RangeError('There is no page 9')
    const { answer, entry } = await call(() => {
      throw cause
    })
    expect(answer).toEqual({ error: 'There is no page 9' })
    expect(entry.error).toBe('There is no page 9')
    expect(entry.cause).toBe(cause)
  })

  test('the error that a tool answers', async () => {
    const { entry } = await call(() => ({ id: '9:9', error: 'There is no layer 9:9' }))
    expect(entry.error).toBe('There is no layer 9:9')
    expect(entry.cause).toBeUndefined()
  })

  test('no error when there is none', async () => {
    expect((await call(() => ({ id: '1:2' }))).entry.error).toBeUndefined()
  })
})
