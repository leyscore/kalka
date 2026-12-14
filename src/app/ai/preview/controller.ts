import { noop, useDebounceFn, useEventListener } from '@vueuse/core'

import { createStreamingJSXParser, type JSXPreviewNode } from '@kalka/design-jsx'

import {
  readHTMLPreviewInput,
  readPreviewInput,
  type HTMLPreviewInput,
  type RenderPreviewInput
} from './input'

const PREVIEW_INTERVAL_MS = 120
const HTML_INTERVAL_MS = 80
const MAX_INPUT_LENGTH = 256_000
const MAX_PREVIEW_CALLS = 4

export interface PreviewArtifact {
  show(): void
  dispose(): void
}

interface PreviewDependencies<Target> {
  onIdle?(): void
  capture(): Target | null
  isCurrent(target: Target): boolean
  buildHTML?(target: Target, input: HTMLPreviewInput, callId: string): PreviewArtifact | null
  build(
    target: Target,
    tree: JSXPreviewNode,
    input: RenderPreviewInput,
    signal: AbortSignal,
    /** The tool call previewed: each build of one call replaces the one before. */
    callId: string
  ): Promise<PreviewArtifact | null>
}

interface PreviewCall<Target> {
  target: Target
  input: string
  jsx: string
  parser: ReturnType<typeof createStreamingJSXParser> | null
  revision: number
  busy: boolean
  /** Coalesces deltas into at most one preview per interval. */
  schedule(): void
  abort: AbortController
  stopAbortListener(): void
  artifact?: PreviewArtifact
}

/** Owns one bounded set of speculative tool calls. Never waits for rendering in a model callback. */
export function createPreviewController<Target>(deps: PreviewDependencies<Target>) {
  const calls = new Map<string, PreviewCall<Target>>()

  function finish(id: string): void {
    const call = calls.get(id)
    if (!call) return
    calls.delete(id)
    call.abort.abort()
    call.stopAbortListener()
    call.artifact?.dispose()
    if (calls.size === 0) deps.onIdle?.()
  }

  function clear(): void {
    for (const id of calls.keys()) finish(id)
  }

  /** The document changed under the previews: drop what they show and rebuild, keeping the calls. */
  function invalidate(): void {
    for (const call of calls.values()) {
      // HTML has no graph copy to invalidate. Keep it visible during the final import.
      if (call.parser) {
        call.artifact?.dispose()
        call.artifact = undefined
      }
      call.revision++
      if (!call.busy) call.schedule()
    }
  }

  function start(id: string, signal?: AbortSignal, tool: 'render' | 'write_html' = 'render'): void {
    finish(id)
    if (signal?.aborted || calls.size >= MAX_PREVIEW_CALLS) return
    const target = deps.capture()
    if (!target) return
    // Trailing with a cap: a lone delta still flushes, and a burst flushes once per interval.
    const interval = tool === 'write_html' ? HTML_INTERVAL_MS : PREVIEW_INTERVAL_MS
    const scheduledFlush = useDebounceFn(() => flush(id), interval, {
      maxWait: interval
    })
    calls.set(id, {
      target,
      input: '',
      jsx: '',
      parser: tool === 'render' ? createStreamingJSXParser() : null,
      revision: 0,
      busy: false,
      schedule: () => void scheduledFlush(),
      abort: new AbortController(),
      stopAbortListener: signal
        ? useEventListener(signal, 'abort', () => finish(id), { once: true })
        : noop
    })
  }

  function delta(id: string, chunk: string): void {
    const call = calls.get(id)
    if (!call) return
    if (!deps.isCurrent(call.target) || call.input.length + chunk.length > MAX_INPUT_LENGTH) {
      finish(id)
      return
    }
    call.input += chunk
    call.revision++
    if (!call.busy) call.schedule()
  }

  async function flush(id: string): Promise<void> {
    const call = calls.get(id)
    if (!call || call.busy) return
    if (!deps.isCurrent(call.target)) {
      finish(id)
      return
    }
    const revision = call.revision
    call.busy = true
    try {
      let artifact: PreviewArtifact | null
      if (call.parser) {
        const input = readPreviewInput(call.input)
        if (!input) return
        // Partial JSON decoders may revise an incomplete escape.
        if (!input.jsx.startsWith(call.jsx)) {
          call.parser.reset()
          call.jsx = ''
        }
        const snapshot = call.parser.append(input.jsx.slice(call.jsx.length))
        call.jsx = input.jsx
        if (!snapshot.tree) return
        artifact = await deps.build(call.target, snapshot.tree, input, call.abort.signal, id)
      } else {
        const input = readHTMLPreviewInput(call.input)
        if (!input || !deps.buildHTML) return
        artifact = deps.buildHTML(call.target, input, id)
      }
      if (!artifact) return
      // A newer revision still shows this artifact; `finally` renders the newer one next.
      if (calls.get(id) !== call || call.abort.signal.aborted || !deps.isCurrent(call.target)) {
        artifact.dispose()
        return
      }
      call.artifact?.dispose()
      call.artifact = artifact
      artifact.show()
    } catch {
      // Disable this speculative call; authoritative execution still reports any actual error.
      if (calls.get(id) === call) finish(id)
    } finally {
      call.busy = false
      if (calls.get(id) === call && revision !== call.revision) call.schedule()
    }
  }

  return {
    start,
    delta,
    finish,
    clear,
    invalidate,
    flush,
    showingHTML(id: string) {
      const call = calls.get(id)
      return !!call?.artifact && !call.parser
    }
  }
}
