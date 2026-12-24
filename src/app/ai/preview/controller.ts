import { useDebounceFn } from '@vueuse/core'

import { createStreamingJSXParser, type JSXPreviewNode } from '@kalka/design-jsx'

import {
  readHTMLPreviewInput,
  readPreviewInput,
  type HTMLPreviewInput,
  type RenderPreviewInput
} from './input'

type PreviewTool = 'render' | 'write_html'

/** At most one picture per interval; HTML is cheaper to draw, so it is drawn more often. */
const INTERVAL_MS: Record<PreviewTool, number> = { render: 120, write_html: 80 }
const MAX_INPUT_LENGTH = 256_000
const MAX_CALLS = 4

/** One drawn picture of a draft. */
export interface PreviewArtifact {
  show: () => void
  dispose: () => void
}

interface PreviewDependencies<Target> {
  /** What a draft that starts now would be drawn in, or null where nothing can be. */
  capture: () => Target | null
  isCurrent: (target: Target) => boolean
  build: (
    target: Target,
    tree: JSXPreviewNode,
    input: RenderPreviewInput,
    signal: AbortSignal,
    /** The tool call previewed: each build of one call replaces the one before. */
    callId: string
  ) => Promise<PreviewArtifact | null>
  buildHTML?: (target: Target, input: HTMLPreviewInput, callId: string) => PreviewArtifact | null
  /** The last draft ended. */
  onIdle?: () => void
}

interface PreviewCall<Target> {
  tool: PreviewTool
  target: Target
  /** The tool's arguments as streamed so far: JSON that usually stops midway. */
  input: string
  /** Changes with every reason to draw again. */
  revision: number
  drawing: boolean
  draw: (input: string) => Promise<PreviewArtifact | null>
  schedule: () => unknown
  /** Stops the drawing under way, and following the request the call belongs to. */
  abort: AbortController
  artifact?: PreviewArtifact
}

/** Reads a growing JSX draft, parsing only what was added since the last time. */
function createJSXReader() {
  const parser = createStreamingJSXParser()
  let parsed = ''
  return (source: string) => {
    const input = readPreviewInput(source)
    if (!input) return null
    // The decoder can take back characters it guessed, so text that no longer matches is parsed
    // again.
    if (!input.jsx.startsWith(parsed)) {
      parser.reset()
      parsed = ''
    }
    const { tree } = parser.append(input.jsx.slice(parsed.length))
    parsed = input.jsx
    return tree ? { tree, input } : null
  }
}

/**
 * Draws the calls being streamed, a limited number at a time. The model's callbacks only schedule
 * work and return at once.
 */
export function createPreviewController<Target>(deps: PreviewDependencies<Target>) {
  const calls = new Map<string, PreviewCall<Target>>()

  function drawer(id: string, tool: PreviewTool, target: Target, signal: AbortSignal) {
    if (tool === 'write_html') {
      return async (source: string) => {
        const input = readHTMLPreviewInput(source)
        return (input && deps.buildHTML?.(target, input, id)) ?? null
      }
    }
    const read = createJSXReader()
    return async (source: string) => {
      const draft = read(source)
      return draft ? deps.build(target, draft.tree, draft.input, signal, id) : null
    }
  }

  function replaceArtifact(call: PreviewCall<Target>, artifact?: PreviewArtifact): void {
    call.artifact?.dispose()
    call.artifact = artifact
    artifact?.show()
  }

  function redraw(call: PreviewCall<Target>): void {
    call.revision += 1
    // A drawing under way schedules the next one itself.
    if (!call.drawing) call.schedule()
  }

  function finish(id: string): void {
    const ended = calls.get(id)
    if (!ended || !calls.delete(id)) return
    ended.abort.abort()
    replaceArtifact(ended)
    if (calls.size === 0) deps.onIdle?.()
  }

  function start(id: string, signal?: AbortSignal, tool: PreviewTool = 'render'): void {
    finish(id)
    if (signal?.aborted || calls.size >= MAX_CALLS) return
    const target = deps.capture()
    if (!target) return
    const abort = new AbortController()
    const wait = INTERVAL_MS[tool]
    calls.set(id, {
      tool,
      target,
      input: '',
      revision: 0,
      drawing: false,
      draw: drawer(id, tool, target, abort.signal),
      // Trailing with a cap: a lone delta still draws, and a burst draws once per interval.
      schedule: useDebounceFn(() => flush(id), wait, { maxWait: wait }),
      abort
    })
    signal?.addEventListener('abort', () => finish(id), { signal: abort.signal })
  }

  function delta(id: string, chunk: string): void {
    const call = calls.get(id)
    if (!call) return
    call.input += chunk
    if (call.input.length <= MAX_INPUT_LENGTH && deps.isCurrent(call.target)) redraw(call)
    else finish(id)
  }

  /** Draws what a call has streamed, now. */
  async function flush(id: string): Promise<void> {
    const call = calls.get(id)
    if (!call || call.drawing) return
    if (!deps.isCurrent(call.target)) {
      finish(id)
      return
    }
    const { revision } = call
    const isOpen = () => calls.get(id) === call
    call.drawing = true
    try {
      const artifact = await call.draw(call.input)
      // A newer revision still shows this artifact; the newer one is drawn next.
      if (artifact && isOpen() && deps.isCurrent(call.target)) replaceArtifact(call, artifact)
      else artifact?.dispose()
    } catch {
      // A preview is optional: this one stops, and the real call will report what is wrong.
      if (isOpen()) finish(id)
    } finally {
      call.drawing = false
      if (isOpen() && revision !== call.revision) call.schedule()
    }
  }

  return {
    start,
    delta,
    finish,
    flush,
    clear(): void {
      for (const id of calls.keys()) finish(id)
    },
    /**
     * For edits made while previews are open: what is drawn is stale, but the calls go on and are
     * drawn again.
     */
    invalidate(): void {
      for (const call of calls.values()) {
        // HTML has no graph copy to invalidate. Keep it visible during the final import.
        if (call.tool === 'write_html') continue
        replaceArtifact(call)
        redraw(call)
      }
    },
    showingHTML(id: string): boolean {
      const call = calls.get(id)
      return call?.tool === 'write_html' && call.artifact !== undefined
    }
  }
}
