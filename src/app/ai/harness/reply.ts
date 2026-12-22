import type { UIMessageChunk } from 'ai'

import type { HarnessTurnEvent } from '@kalka/harness'

type Segment = 'text' | 'reasoning'

/** One turn's reply as the chat reads it. Once it ended, whatever still arrives is dropped. */
export interface HarnessReply {
  open: (controller: ReadableStreamDefaultController<UIMessageChunk>) => void
  add: (event: HarnessTurnEvent) => void
  /** Ends a complete reply, with its text and its thoughts. */
  finish: () => void
  /** Ends a reply where it is, as Stop does. */
  stop: () => void
  fail: (message: string) => void
  /** The reader went away, so there is nobody left to write to. */
  drop: () => void
}

export function createHarnessReply(id: string): HarnessReply {
  const ids: Record<Segment, string> = { text: `text-${id}`, reasoning: `reasoning-text-${id}` }
  const started = new Set<Segment>()
  let output: ReadableStreamDefaultController<UIMessageChunk> | undefined

  function write(chunk: UIMessageChunk): void {
    output?.enqueue(chunk)
  }

  function append(segment: Segment, delta: string): void {
    if (!started.has(segment)) {
      started.add(segment)
      write({ type: `${segment}-start`, id: ids[segment] })
    }
    write({ type: `${segment}-delta`, id: ids[segment], delta })
  }

  function close(): void {
    const ending = output
    output = undefined
    ending?.close()
  }

  function stop(): void {
    write({ type: 'finish-step' })
    write({ type: 'finish', finishReason: 'stop' })
    close()
  }

  return {
    open(controller) {
      output = controller
      write({ type: 'start' })
      write({ type: 'start-step' })
    },
    add(event) {
      switch (event.type) {
        case 'text-delta':
          append('text', event.text)
          break
        case 'reasoning-delta':
          append('reasoning', event.text)
          break
        case 'tool-call': {
          const { toolCallId, toolName, input } = event
          write({
            type: 'tool-input-available',
            toolCallId,
            toolName,
            input,
            providerExecuted: true
          })
          break
        }
        case 'tool-result': {
          const { toolCallId, output: result } = event
          write({
            type: 'tool-output-available',
            toolCallId,
            output: result,
            providerExecuted: true
          })
          break
        }
        case 'error':
          write({ type: 'error', errorText: event.message })
          break
        case 'finish':
          // The turn's own answer ends the reply.
          break
      }
    },
    finish() {
      for (const segment of ['reasoning', 'text'] as const) {
        if (started.has(segment)) write({ type: `${segment}-end`, id: ids[segment] })
      }
      stop()
    },
    stop,
    fail(errorText) {
      write({ type: 'error', errorText })
      close()
    },
    drop() {
      output = undefined
    }
  }
}
