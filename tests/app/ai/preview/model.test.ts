import { afterEach, expect, it } from 'bun:test'

import { convertReadableStreamToArray } from 'ai/test'

import { createRenderStreamModel } from '#tests/helpers/chat/render-stream/model'

const JSX = '<Text>Quotes " backslash \\ newline\n 😀 checkpoint</Text>'

let agent: ReturnType<typeof createRenderStreamModel> | undefined
afterEach(() => agent?.dispose())

/** An agent that draws `JSX`, pausing twice on the way, and what it streams for a request. */
async function drawing(abortSignal?: AbortSignal) {
  const model = createRenderStreamModel({
    jsx: JSX,
    placement: { x: 80, y: 100 },
    pauseAfter: ['checkpoint', '</Text>']
  })
  agent = model
  expect(model.ready()).toBe(false)
  const { stream } = await model.model.doStream({ prompt: [], abortSignal })
  expect(model.ready()).toBe(true)
  return { ...model, stream }
}

it('streams the arguments up to each pause, then the call they add up to', async () => {
  const { stream, advance, complete, model } = await drawing()
  const [paused, whole] = stream.tee()
  const written: string[] = []
  const reader = paused.getReader()
  advance()
  while (written.length === 0) {
    const { value } = await reader.read()
    if (value?.type === 'tool-input-delta') written.push(value.delta)
  }
  expect(written[0]).toEndWith('checkpoint')

  complete()
  const chunks = await convertReadableStreamToArray(whole)
  const input = chunks
    .map((chunk) => (chunk.type === 'tool-input-delta' ? chunk.delta : ''))
    .join('')
  expect(JSON.parse(input)).toEqual({ x: 80, y: 100, jsx: JSX })
  expect(chunks.find(({ type }) => type === 'tool-call')).toMatchObject({ input })

  // Once the call has run, the agent says so and is done.
  const answer = await model.doStream({ prompt: [] })
  const said = await convertReadableStreamToArray(answer.stream)
  expect(said).toContainEqual({ type: 'text-delta', id: 'done', delta: 'Rendered.' })
})

it('never makes the call when it is stopped at a pause', async () => {
  const request = new AbortController()
  const { stream } = await drawing(request.signal)
  request.abort()
  const types = (await convertReadableStreamToArray(stream)).map(({ type }) => type)
  expect(types).not.toContain('tool-call')
})

it('can lose its provider at a pause', async () => {
  const { stream, fail } = await drawing()
  fail()
  await expect(convertReadableStreamToArray(stream)).rejects.toThrow('Provider disconnected')
})

it('refuses to pause where the arguments never get to', () => {
  const nowhere = () => createRenderStreamModel({ jsx: JSX, pauseAfter: ['not present'] })
  expect(nowhere).toThrow('checkpoint not found')
})
