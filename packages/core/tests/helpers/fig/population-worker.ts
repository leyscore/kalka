import { mock } from 'bun:test'

import type { SceneGraph } from '@kalka/scene-graph'

import { createPopulationWorkerClient } from '#core/kiwi/fig/population/client'
import type { FigSessionPopulateRequest, FigSessionResponse } from '#core/kiwi/fig/session/protocol'

type PopulationResult = Extract<FigSessionResponse, { type: 'population-result' }>

/**
 * A `Worker` that accepts messages and never answers. Session tests register it so the population
 * client reports a worker as available without starting a real worker thread.
 */
export function inertPopulationWorker(): Worker {
  return {
    terminate: () => undefined,
    postMessage: () => undefined,
    onerror: null,
    onmessage: null,
    onmessageerror: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => true
  }
}

/** A client whose worker answers only what a test has it answer. */
export function manualPopulation(graph: SceneGraph) {
  const asked: FigSessionPopulateRequest[] = []
  const worker = {
    onmessage: null,
    onerror: null,
    postMessage: () => undefined,
    terminate: mock(() => undefined)
  }
  const port: Pick<MessagePort, 'postMessage' | 'start' | 'close' | 'onmessage'> = {
    onmessage: null,
    postMessage: (message) => {
      if (message.type === 'populate') asked.push(message)
    },
    start: () => undefined,
    close: () => undefined
  }
  const client = createPopulationWorkerClient(graph, worker, port)
  /** Answers the last page asked for, `ahead` revisions after the one the request started from. */
  const answer = (
    result: Omit<PopulationResult, 'type' | 'requestId' | 'baseRevision'>,
    ahead = 0
  ) => {
    const request = asked.at(-1)
    if (!request) throw new Error('No page was asked for')
    const { requestId, baseRevision } = request
    const data = structuredClone({
      ...result,
      type: 'population-result' as const,
      requestId,
      baseRevision: baseRevision + ahead
    })
    port.onmessage?.call(
      port as MessagePort,
      new MessageEvent<FigSessionResponse>('message', { data })
    )
  }
  return { client, worker, answer }
}
