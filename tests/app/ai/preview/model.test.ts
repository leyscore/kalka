import { afterEach, expect, it } from 'bun:test'

import { convertReadableStreamToArray } from 'ai/test'

import { heldModel } from '#tests/helpers/chat/held-model'

const JSX = '<Text>Quotes " backslash \\ newline\n 😀 checkpoint</Text>'

let held: ReturnType<typeof heldModel> | undefined
afterEach(() => held?.leave())

/** A model held twice while it draws `JSX`, and what it streams for a first request. */
async function drawing(abortSignal?: AbortSignal) {
  const drawer = heldModel({
    jsx: JSX,
    placement: { x: 80, y: 100 },
    holdAfter: ['checkpoint', '</Text>']
  })
  held = drawer
  expect(drawer.requests()).toBe(0)
  const { stream } = await drawer.model.doStream({ prompt: [], abortSignal })
  expect(drawer.requests()).toBe(1)
  return { ...drawer, stream }
}

it('streams the input up to where it is held, then the call it adds up to', async () => {
  const { stream, next, finish, model } = await drawing()
  const [first, whole] = stream.tee()
  next()
  const reader = first.getReader()
  const started = [await reader.read(), await reader.read(), await reader.read()]
  const heldAt = started.at(-1)?.value
  expect(heldAt?.type === 'tool-input-delta' && heldAt.delta).toEndWith('checkpoint')

  finish()
  const parts = await convertReadableStreamToArray(whole)
  const input = parts.map((part) => (part.type === 'tool-input-delta' ? part.delta : '')).join('')
  expect(JSON.parse(input)).toEqual({ x: 80, y: 100, jsx: JSX })
  expect(parts.find(({ type }) => type === 'tool-call')).toMatchObject({ input })

  // Once the tool has run, the model says so and is done.
  const answer = await model.doStream({ prompt: [] })
  const said = await convertReadableStreamToArray(answer.stream)
  expect(said.filter(({ type }) => type === 'text-delta')).toMatchObject([{ delta: 'Rendered.' }])
})

it('never makes the call when it is stopped while held', async () => {
  const request = new AbortController()
  const { stream } = await drawing(request.signal)
  request.abort()
  const types = (await convertReadableStreamToArray(stream)).map(({ type }) => type)
  expect(types).not.toContain('tool-call')
})

it('can lose its provider while held', async () => {
  const { stream, disconnect } = await drawing()
  disconnect()
  await expect(convertReadableStreamToArray(stream)).rejects.toThrow('Provider disconnected')
})

it('cannot be held where the input never gets to', () => {
  expect(() => heldModel({ jsx: JSX, holdAfter: ['not present'] })).toThrow('Cannot hold after')
})
