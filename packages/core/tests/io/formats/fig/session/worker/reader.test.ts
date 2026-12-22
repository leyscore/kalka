import { expect, test } from 'bun:test'

import { bufferOf, draw } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'

import { createNodeReader, deserializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import type { FigSessionResponse } from '#core/kiwi/fig/session/protocol'

type Response<Type extends FigSessionResponse['type']> = Extract<FigSessionResponse, { type: Type }>

/** The app's side of the worker that reads a file, whose answers can be taken in any order. */
class WorkerLine {
  readonly #worker = new Worker(import.meta.resolve('#core/kiwi/fig/session/worker'), {
    type: 'module'
  })
  readonly #channel = new MessageChannel()
  #answers: FigSessionResponse[] = []
  #arrived = Promise.withResolvers<boolean>()

  constructor(buffer: ArrayBuffer, populate: 'first-page' | 'none') {
    const { port1, port2 } = this.#channel
    port1.onmessage = ({ data }) => {
      this.#answers.push(data)
      this.#arrived.resolve(true)
      this.#arrived = Promise.withResolvers()
    }
    this.#worker.postMessage({ type: 'open', buffer, options: { populate }, port: port2 }, [port2])
  }

  send(request: Record<string, unknown>) {
    this.#channel.port1.postMessage(request)
  }

  /** The answers of a type that came by now. */
  taken<Type extends FigSessionResponse['type']>(type: Type): Response<Type>[] {
    const isOne = (answer: FigSessionResponse): answer is Response<Type> => answer.type === type
    const found = this.#answers.filter(isOne)
    this.#answers = this.#answers.filter((answer) => !isOne(answer))
    return found
  }

  /** The next answer of a type. One that never comes is the test's timeout to report. */
  async next<Type extends FigSessionResponse['type']>(type: Type): Promise<Response<Type>> {
    for (;;) {
      const [first, ...others] = this.taken(type)
      this.#answers.push(...others)
      if (first) return first
      await this.#arrived.promise
    }
  }

  close() {
    this.#channel.port1.close()
    this.#worker.terminate()
  }
}

test.each([
  ['first-page', 1],
  ['none', 0]
] as const)(
  'a worker opens a file with %s read, and reads the others when asked',
  async (populate, layersRead) => {
    const file = await draw((graph) => {
      graph.interVersion = '3.19'
      add(graph, 'TEXT', 'One', { text: 'First' })
      add(graph, 'TEXT', 'Two', { text: 'Second' }, graph.addPage('Second'))
    })
    const line = new WorkerLine(bufferOf(file), populate)
    const readPage = (requestId: string, pageId: string) =>
      line.send({ type: 'populate', requestId, pageId })
    try {
      await line.next('page-manifest')
      const { graph: sent } = await line.next('graph')
      if (!sent) throw new Error('No document was sent')
      // Its layers were sent ahead of it, in parts.
      expect(sent.nodes).toHaveLength(0)
      const layers = createNodeReader()
      for (const { nodes } of line.taken('graph-nodes')) layers.read(nodes)
      const graph = deserializeSceneGraph(sent, layers)
      const [first, second] = graph.getPages()
      expect(graph.interVersion).toBe('3.19')
      expect(graph.getChildren(first.id)).toHaveLength(layersRead)

      line.send({
        type: 'archive',
        requestId: 'archive',
        question: { call: 'original', about: [] }
      })
      expect(await line.next('archive-answer')).toMatchObject({
        requestId: 'archive',
        answer: file
      })

      readPage('unknown', 'missing')
      expect(await line.next('population-error')).toMatchObject({
        requestId: 'unknown',
        error: expect.stringContaining('Unknown graph page')
      })

      readPage('second', second.id)
      const { delta } = await line.next('population-result')
      expect(delta.created.map(([, { text }]) => text)).toContain('Second')

      if (populate === 'first-page') {
        // That was the last page, so the worker let go of the file.
        readPage('again', second.id)
        const { error } = await line.next('population-error')
        expect(error).toContain('no retained reader')
      }
      line.send({ type: 'dispose' })
      await line.next('disposed')
    } finally {
      line.close()
    }
  },
  20_000
)
