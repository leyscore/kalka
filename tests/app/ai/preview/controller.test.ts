import { afterEach, beforeEach, describe, expect, it, jest } from 'bun:test'

import type { JSXPreviewNode } from '@kalka/design-jsx'

import { createPreviewController } from '@/app/ai/preview/controller'
import { readPreviewInput } from '@/app/ai/preview/input'
import { createDeferred } from '@/app/runtime/deferred'

const CALL = 'call'
const CARD = '{"x":100,"y":80,"jsx":"<Frame w={400} h={200}>'

/** A picture that knows whether it is on the canvas. */
class Picture {
  state: 'drawn' | 'shown' | 'gone' = 'drawn'

  show = () => {
    this.state = 'shown'
  }
  dispose = () => {
    this.state = 'gone'
  }
}

/**
 * A page with one agent drawing on it. Every picture made is kept in `pictures`; `drawing` holds
 * them back or makes them fail, and `turnPage` puts another page under the previews.
 */
function studio() {
  const pictures: Picture[] = []
  const trees: JSXPreviewNode[] = []
  const html: string[] = []
  const wait = { drawing: async (): Promise<void> => undefined }
  let page = 1

  function draw(): Picture {
    const picture = new Picture()
    pictures.push(picture)
    return picture
  }
  const previews = createPreviewController({
    capture: () => page,
    isCurrent: (target) => target === page,
    async build(_page, tree) {
      trees.push(tree)
      await wait.drawing()
      return draw()
    },
    buildHTML(_page, input) {
      html.push(input.html)
      return draw()
    }
  })
  return {
    previews,
    trees,
    html,
    wait,
    turnPage: () => page++,
    states: () => pictures.map(({ state }) => state),
    /** Streams more of a call, and draws what there is. */
    async write(text: string, id = CALL): Promise<void> {
      previews.delta(id, text)
      await previews.flush(id)
    }
  }
}

it('reads arguments that stop midway, without guessing at a number', () => {
  expect(readPreviewInput(CARD)).toEqual({ x: 100, y: 80, jsx: '<Frame w={400} h={200}>' })
  expect(readPreviewInput('{"jsx":"<Frame/>","x":1e')).toEqual({ jsx: '<Frame/>' })
  expect(readPreviewInput('{"jsx":12}')).toBeNull()
  expect(readPreviewInput('')).toBeNull()
})

describe('a JSX preview', () => {
  it('replaces each picture with a fuller one, until the call is over', async () => {
    const { previews, trees, states, write } = studio()
    previews.start(CALL)
    previews.delta(CALL, CARD)
    await write('<Text>Hello')
    expect(states()).toEqual(['shown'])
    const [first] = trees
    await write(' world</Text>')
    expect(states()).toEqual(['gone', 'shown'])
    expect(trees[1]?.children).toMatchObject([{ type: 'text', children: ['Hello world'] }])
    // What was drawn first is a tree of its own, which the rest of the stream leaves alone.
    expect(first?.children).toMatchObject([{ type: 'text', children: ['Hello'] }])
    previews.finish(CALL)
    expect(states()).toEqual(['gone', 'gone'])
  })

  it('keeps the last good picture while an attribute is half written', async () => {
    const { previews, states, write } = studio()
    previews.start(CALL)
    await write(CARD)
    await write('<Rect w={')
    expect(states().at(-1)).toBe('shown')
    previews.clear()
    expect(states()).not.toContain('shown')
  })

  it('goes when the request stops, and draws no more', async () => {
    const { previews, states, write } = studio()
    const request = new AbortController()
    previews.start(CALL, request.signal)
    await write(CARD)
    request.abort()
    await write('<Rect/>')
    expect(states()).toEqual(['gone'])
    previews.start(CALL, request.signal)
    await write(CARD)
    expect(states()).toHaveLength(1)
  })

  it('draws again after an edit of the document, and goes on following the call', async () => {
    const { previews, states, write } = studio()
    previews.start(CALL)
    await write(CARD)
    previews.invalidate()
    expect(states()).toEqual(['gone'])
    await previews.flush(CALL)
    expect(states()).toEqual(['gone', 'shown'])
    await write('<Rect/>')
    expect(states()).toEqual(['gone', 'gone', 'shown'])
    previews.clear()
  })

  it('leaves the previews of other calls alone when it ends', async () => {
    const { previews, states, write } = studio()
    for (const id of ['one', 'two']) {
      previews.start(id)
      await write(CARD, id)
    }
    previews.finish('one')
    expect(states()).toEqual(['gone', 'shown'])
    previews.clear()
    expect(states()).toEqual(['gone', 'gone'])
  })

  it('gives up on a call that is too long', async () => {
    const { previews, trees, write } = studio()
    previews.start(CALL)
    await write(CARD + ' '.repeat(256_000))
    await write('<Rect/>')
    expect(trees).toHaveLength(0)
  })

  it('gives up on a call it cannot draw, and says nothing of it', async () => {
    const { previews, trees, wait, write } = studio()
    wait.drawing = () => Promise.reject(new Error('preview unavailable'))
    previews.start(CALL)
    await write(CARD)
    await write('<Rect/>')
    expect(trees).toHaveLength(1)
  })
})

describe('a picture that takes long to draw', () => {
  /** A studio where the first picture of a call is being drawn, until `ready`. */
  function drawingSlowly() {
    const scene = studio()
    const done = createDeferred<undefined>()
    scene.wait.drawing = () => done.promise
    scene.previews.start(CALL)
    const drawn = scene.write(CARD)
    return {
      ...scene,
      async ready(): Promise<void> {
        done.resolve(undefined)
        await drawn
      }
    }
  }

  it('is thrown away once the call is over', async () => {
    const { previews, states, ready } = drawingSlowly()
    previews.finish(CALL)
    await ready()
    expect(states()).toEqual(['gone'])
  })

  it('is thrown away once another page is open', async () => {
    const { turnPage, states, ready } = drawingSlowly()
    turnPage()
    await ready()
    expect(states()).toEqual(['gone'])
  })

  it('is still shown when more was written since, which is drawn after it', async () => {
    const { previews, trees, states, write, ready } = drawingSlowly()
    await write('<Rect/>')
    expect(trees).toHaveLength(1)
    await ready()
    expect(states()).toEqual(['shown'])
    await previews.flush(CALL)
    expect(trees).toHaveLength(2)
    expect(states()).toEqual(['gone', 'shown'])
    previews.clear()
  })
})

describe('drawing by itself', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it('draws a lone piece of JSX once its interval is over', () => {
    const { previews, trees } = studio()
    previews.start(CALL)
    previews.delta(CALL, CARD)
    jest.advanceTimersByTime(119)
    expect(trees).toHaveLength(0)
    jest.advanceTimersByTime(1)
    expect(trees).toHaveLength(1)
    previews.clear()
  })

  it('draws HTML once for a burst, and keeps it while its layers are being made', () => {
    const { previews, html } = studio()
    const request = new AbortController()
    previews.start(CALL, request.signal, 'write_html')
    previews.delta(CALL, '{"x":5,"html":"<section>')
    previews.delta(CALL, 'Hello')
    jest.advanceTimersByTime(100)
    expect(html).toEqual(['<section>Hello'])
  })
})

it('keeps showing HTML through edits of the document, until Stop', async () => {
  const { previews, html, states, write } = studio()
  const request = new AbortController()
  previews.start(CALL, request.signal, 'write_html')
  await write('{"html":"<section>Hello')
  expect(previews.showingHTML(CALL)).toBe(true)
  for (let layer = 0; layer < 100; layer++) previews.invalidate()
  await previews.flush(CALL)
  expect(states().at(-1)).toBe('shown')
  const drawings = html.length

  request.abort()
  expect(states()).not.toContain('shown')
  expect(previews.showingHTML(CALL)).toBe(false)
  await previews.flush(CALL)
  expect(html).toHaveLength(drawings)
})
