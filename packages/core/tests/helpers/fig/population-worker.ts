import { mock } from 'bun:test'

import type { SceneGraph } from '@kalka/scene-graph'

import {
  figPopulationWorker,
  registerFigPopulationWorker,
  type FigPageReader
} from '#core/kiwi/fig/population/client'
import type { FigSessionResponse } from '#core/kiwi/fig/session/protocol'

type Answer<Type extends FigSessionResponse['type']> = Extract<FigSessionResponse, { type: Type }>
type PageAnswer =
  | Omit<Answer<'population-result'>, 'requestId' | 'checkpoint'>
  | Omit<Answer<'population-progress'>, 'requestId'>
  | Omit<Answer<'population-error'>, 'requestId'>

/** What a page load that found nothing new says. */
export const nothingNew = {
  type: 'population-result' as const,
  populated: true,
  pageComplete: true,
  delta: { created: [], updated: [], deleted: [], instanceIndex: new Map<string, Set<string>>() }
}

/** Gives a document a worker that loads its pages, and answers only what a test has it answer. */
export function manualPopulation(graph: SceneGraph) {
  /** What the worker was sent, in order. */
  const sent: { type: string; requestId?: string; step?: boolean }[] = []
  const stop = mock(() => undefined)
  const worker: FigPageReader['worker'] = { onerror: null }
  const port: FigPageReader['port'] = {
    onmessage: null,
    postMessage: (message) => void sent.push(message),
    start: () => undefined
  }
  registerFigPopulationWorker(graph, { worker, port, stop })
  const client = figPopulationWorker(graph)
  if (!client) throw new Error('The document has no worker')
  /** Answers the last page asked for. */
  const answer = (message: PageAnswer) => {
    const requestId = sent.findLast(({ type }) => type === 'populate')?.requestId
    if (!requestId) throw new Error('No page was asked for')
    const checkpoint = { sources: [], componentIds: [], savedSizeNodeIds: [], loadedPageIds: [] }
    const data = structuredClone({
      checkpoint: { ...checkpoint, components: [] },
      ...message,
      requestId
    })
    port.onmessage?.call(port as MessagePort, new MessageEvent('message', { data }))
  }
  return { client, stop, sent, answer }
}
