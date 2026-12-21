import { expect, test } from 'bun:test'

import { exportFigFile } from '@kalka/core/io'
import { initCodec } from '@kalka/core/kiwi'
import { SceneGraph } from '@kalka/scene-graph'

import type { FigSessionResponse } from '#core/kiwi/fig/session/protocol'

test.each(['first-page', 'none'] as const)(
  'session worker opens and populates with %s',
  async (populate) => {
    await initCodec()
    const graph = new SceneGraph()
    graph.interVersion = '3.19'
    graph.createNode('TEXT', graph.getPages()[0].id, { text: 'First' })
    graph.createNode('TEXT', graph.addPage('Second').id, { text: 'Second' })
    const bytes = await exportFigFile(graph)
    const worker = new Worker(import.meta.resolve('#core/kiwi/fig/session/worker'), {
      type: 'module'
    })
    const channel = new MessageChannel()
    const messages: FigSessionResponse[] = []
    let notify: (() => void) | undefined
    channel.port1.onmessage = (event) => {
      messages.push(event.data)
      notify?.()
    }
    const wait = (type: string) =>
      new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${type}`)), 10000)
        notify = () => {
          clearTimeout(timeout)
          resolve()
        }
      })
    const next = async (type: FigSessionResponse['type']): Promise<FigSessionResponse> => {
      for (;;) {
        const index = messages.findIndex((message) => message.type === type)
        if (index !== -1) return messages.splice(index, 1)[0]
        await wait(type)
      }
    }
    try {
      worker.postMessage(
        {
          type: 'open',
          buffer: bytes.slice().buffer,
          options: { populate },
          port: channel.port2
        },
        [channel.port2]
      )
      expect((await next('page-manifest')).type).toBe('page-manifest')
      const opened = await next('graph')
      if (opened.type !== 'graph' || !opened.graph) throw new Error('Missing worker graph')
      const { createNodeReader, deserializeSceneGraph } =
        await import('#core/kiwi/fig/parse/transfer')
      // The layers came ahead of the graph, in parts.
      const layers = createNodeReader()
      for (const message of messages.splice(0))
        if (message.type === 'graph-nodes') layers.read(message.nodes)
        else messages.push(message)
      const { nodes: sentNodes } = opened.graph
      expect(sentNodes).toHaveLength(0)
      const received = deserializeSceneGraph(opened.graph, layers)
      // The document's Inter comes across with it.
      expect(received.interVersion).toBe('3.19')
      expect(received.getChildren(received.getPages()[0].id)).toHaveLength(
        populate === 'none' ? 0 : 1
      )
      channel.port1.postMessage({ type: 'original-archive', requestId: 'archive' })
      const archive = await next('original-archive-result')
      if (archive.type !== 'original-archive-result') throw new Error('Missing archive response')
      expect(archive.bytes).toEqual(bytes)
      channel.port1.postMessage({
        type: 'populate',
        requestId: 'bad-page',
        baseRevision: 0,
        pageId: 'missing'
      })
      const failure = await next('population-error')
      if (failure.type !== 'population-error') throw new Error('Missing population error')
      expect(failure.requestId).toBe('bad-page')
      expect(failure.error).toContain('Unknown graph page')
      const page = received.getPages()[1]
      channel.port1.postMessage({
        type: 'populate',
        requestId: 'page-2',
        baseRevision: 0,
        pageId: page.id
      })
      const result = await next('population-result')
      expect(result.type).toBe('population-result')
      if (result.type === 'population-result')
        expect(result.delta.created.some(([, fields]) => fields.text === 'Second')).toBe(true)
      if (populate === 'first-page') {
        // Every page is loaded now, so the worker let go of its reader.
        channel.port1.postMessage({
          type: 'populate',
          requestId: 'after-all',
          baseRevision: 0,
          pageId: page.id
        })
        const retired = await next('population-error')
        if (retired.type !== 'population-error') throw new Error('Missing population error')
        expect(retired.error).toContain('no retained reader')
      }
      channel.port1.postMessage({ type: 'dispose' })
      await next('disposed')
    } finally {
      channel.port1.close()
      worker.terminate()
    }
  },
  20000
)
