import { once } from 'node:events'
import { createInterface } from 'node:readline'

import type { HarnessRequest, HarnessSidecarMessage, JSONValue } from './protocol'
import { parseHarnessRequest } from './protocol'
import type { HarnessSessionService } from './service'

export interface SidecarOptions {
  service: HarnessSessionService
  input: NodeJS.ReadableStream
  /** Resolves once the host can take more. */
  write: (text: string) => Promise<void>
}

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

type ParsedLine = { request: HarnessRequest } | { problem: string }

function parse(line: string): ParsedLine {
  try {
    return { request: parseHarnessRequest(line) }
  } catch (error) {
    return { problem: messageOf(error) }
  }
}

/**
 * Answers a host's requests until it asks to shut down, closes its end or `stop` is called, then
 * lets the running turns finish and stops the sessions. Requests are answered in order, except
 * turns: they run beside the others, so one can be cancelled while it streams.
 */
export function startSidecar({ service, input, write }: SidecarOptions) {
  const send = (message: HarnessSidecarMessage) => write(`${JSON.stringify(message)}\n`)

  async function run(request: HarnessRequest): Promise<JSONValue> {
    switch (request.method) {
      case 'service.capabilities':
        return service.capabilities()
      case 'service.shutdown':
        await service.shutdown()
        return { shutdown: true }
      case 'session.create': {
        const { sessionId, configuration } = request.params
        return service.createSession(sessionId, configuration)
      }
      case 'session.turn': {
        const { sessionId, prompt } = request.params
        for await (const event of service.runTurn(sessionId, prompt))
          await send({ type: 'turn.event', id: request.id, event })
        return service.lastTurnCancelled(sessionId) ? { cancelled: true } : { completed: true }
      }
      case 'session.cancel':
        service.cancelTurn(request.params.sessionId)
        return { cancelled: true }
      case 'session.stop':
        await service.stopSession(request.params.sessionId)
        return { stopped: true }
      default:
        await service.destroySession(request.params.sessionId)
        return { destroyed: true }
    }
  }

  /** Whether the request went through, which only matters for a shutdown. */
  async function answer(request: HarnessRequest): Promise<boolean> {
    const { id } = request
    try {
      await send({ type: 'response', id, result: await run(request) })
      return true
    } catch (error) {
      await send({ type: 'response', id, error: messageOf(error) })
      return false
    }
  }

  const lines = createInterface({ input, crlfDelay: Infinity })
  const turns = new Set<Promise<unknown>>()
  let isShutDown = false

  async function answerInOrder(line: ParsedLine): Promise<void> {
    if (isShutDown) return
    if ('problem' in line) {
      // It has no id to answer to, so what the host logs of it has to do.
      console.warn('Malformed Harness request:', line.problem)
      await send({ type: 'response', id: 'unknown', error: line.problem })
      return
    }
    const isAnswered = await answer(line.request)
    if (!isAnswered || line.request.method !== 'service.shutdown') return
    isShutDown = true
    lines.close()
  }

  let previous = Promise.resolve()
  lines.on('line', (text) => {
    const line = parse(text)
    if ('request' in line && line.request.method === 'session.turn') {
      const turn = answer(line.request).finally(() => turns.delete(turn))
      turns.add(turn)
    } else {
      previous = previous.then(() => answerInOrder(line))
    }
  })

  async function finish(): Promise<void> {
    await once(lines, 'close')
    await previous
    await Promise.allSettled(turns)
    await service.shutdown()
  }
  return { finished: finish(), stop: () => lines.close() }
}
