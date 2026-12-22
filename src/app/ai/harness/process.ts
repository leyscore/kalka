import * as v from 'valibot'

import type { HarnessSidecarMessage, JSONValue } from '@kalka/harness'

import { spawnRawProcess, type TauriChild } from '@/app/tauri/process'

/** `JSON.parse` only makes JSON values, so all there is to check is that one was sent. */
const json = v.custom<JSONValue>((value) => value !== undefined)
const text = v.string()
const toolCall = { toolCallId: text, toolName: text }

const turnEvent = v.variant('type', [
  v.object({ type: v.literal('text-delta'), text }),
  v.object({ type: v.literal('reasoning-delta'), text }),
  v.object({ type: v.literal('tool-call'), ...toolCall, input: json }),
  v.object({ type: v.literal('tool-result'), ...toolCall, output: json }),
  v.object({ type: v.literal('finish'), finishReason: text }),
  v.object({ type: v.literal('error'), message: text })
])

/** One line of the companion's output. */
const sidecarLine = v.pipe(
  text,
  v.parseJson(),
  v.variant('type', [
    v.object({
      type: v.literal('response'),
      id: text,
      result: v.optional(json),
      error: v.optional(text)
    }),
    v.object({ type: v.literal('turn.event'), id: text, event: turnEvent })
  ])
) satisfies v.GenericSchema<string, HarnessSidecarMessage>

export interface HarnessProcess {
  child: TauriChild
  messages: ReadableStream<HarnessSidecarMessage>
  send: (request: object) => Promise<void>
}

/** Starts the companion that runs Pi; both sides write one JSON message per line. */
export async function spawnHarnessProcess(options: {
  environment: Record<string, string>
  onUnexpectedClose: () => void
}): Promise<HarnessProcess> {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let unfinished = ''
  let output: ReadableStreamDefaultController<HarnessSidecarMessage> | undefined
  const messages = new ReadableStream<HarnessSidecarMessage>({
    start(controller) {
      output = controller
    }
  })

  function receive(line: string): void {
    if (!line.trim()) return
    const message = v.safeParse(sidecarLine, line)
    if (message.success) output?.enqueue(message.output)
    else console.warn('[Harness] Ignoring malformed sidecar output:', v.summarize(message.issues))
  }

  const child = await spawnRawProcess({
    command: 'kalka-harness',
    env: options.environment,
    onOutput(chunk) {
      const lines = (unfinished + decoder.decode(chunk, { stream: true })).split('\n')
      unfinished = lines.pop() ?? ''
      lines.forEach(receive)
    },
    // The companion reports failures in its messages; this is only for whoever reads the log.
    onLog: (log) => console.warn('[Harness]', log),
    onClose() {
      output?.close()
      output = undefined
      options.onUnexpectedClose()
    }
  })

  return {
    child,
    messages,
    send: (request) => child.write(Array.from(encoder.encode(`${JSON.stringify(request)}\n`)))
  }
}
