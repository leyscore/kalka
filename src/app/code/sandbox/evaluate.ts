import { groupBy } from 'es-toolkit/array'

import { IS_BROWSER } from '@kalka/core/constants'
import {
  DESIGN_JSX_ELEMENTS,
  DESIGN_JSX_HELPERS,
  transformDesignJSXProgram
} from '@kalka/design-jsx'

import { SANDBOX_PATH, SANDBOX_WORKER_SOURCE } from './document'
import {
  resolveDesignJSXLimits,
  type DesignJSXSandboxLimits,
  type DesignJSXSandboxResult
} from './types'
import { validateDesignJSXOutput } from './validate'

/** Each tag's runtime type; `Button.Root` is `Root` in an object of the parts of `Button`. */
function elementTags() {
  const tags: Record<string, string | Record<string, string>> = {}
  const spaces = groupBy(DESIGN_JSX_ELEMENTS, ({ name }) => name.split('.')[0])
  for (const [space, elements] of Object.entries(spaces)) {
    const parts = elements.map(({ name, runtimeType }) => [name.split('.')[1], runtimeType])
    tags[space] = elements[0].name === space ? elements[0].runtimeType : Object.fromEntries(parts)
  }
  return tags
}

/** What a program sees: the elements, and the helpers' names. */
const vocabulary = {
  elements: elementTags(),
  helpers: DESIGN_JSX_HELPERS.map(({ name }) => name)
}

type SandboxMessage =
  | { type: 'kalka-design-jsx-ready' }
  | { type: 'kalka-design-jsx-result'; id: string; ok: true; value: unknown }
  | { type: 'kalka-design-jsx-result'; id: string; ok: false; error?: string }

/** The first message from the sandbox that `pick` takes something from, within `wait` ms. */
function messageFrom<T>(
  frame: HTMLIFrameElement,
  pick: (message: SandboxMessage) => T | undefined,
  wait: number,
  tooLate: string
): Promise<T> {
  return new Promise((resolve, reject) => {
    const listening = new AbortController()
    const timer = setTimeout(() => {
      listening.abort()
      reject(new Error(tooLate))
    }, wait)
    function receive({ source, origin, data }: MessageEvent<SandboxMessage>) {
      // The sandbox's origin is opaque, which messages report as "null".
      if (source !== frame.contentWindow || origin !== 'null') return
      const picked = pick(data)
      if (picked === undefined) return
      listening.abort()
      clearTimeout(timer)
      resolve(picked)
    }
    window.addEventListener('message', receive, { signal: listening.signal })
  })
}

/** Runs a transformed program in a sandbox of its own, which goes away with its answer. */
async function run(code: string, limits: ReturnType<typeof resolveDesignJSXLimits>) {
  const id = crypto.randomUUID()
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.src = new URL(SANDBOX_PATH, window.location.origin).href
  document.body.append(frame)
  try {
    await messageFrom(
      frame,
      ({ type }) => type === 'kalka-design-jsx-ready' || undefined,
      limits.readyTimeoutMs,
      'Design JSX sandbox did not become ready.'
    )
    const program = { id, code, limits, ...vocabulary, workerSource: SANDBOX_WORKER_SOURCE }
    frame.contentWindow?.postMessage({ type: 'kalka-design-jsx-run', ...program }, '*')
    const result = await messageFrom(
      frame,
      (message) =>
        message.type === 'kalka-design-jsx-result' && message.id === id ? message : undefined,
      limits.timeoutMs,
      'Design JSX execution timed out.'
    )
    if (!result.ok) throw new Error(result.error ?? 'Design JSX execution failed.')
    return result.value
  } finally {
    frame.remove()
  }
}

/** Runs Design JSX in the sandbox and returns the elements it makes, as checked plain data. */
export async function evaluateDesignJSX(
  source: string,
  overrides?: DesignJSXSandboxLimits
): Promise<DesignJSXSandboxResult> {
  if (!IS_BROWSER) return { ok: false, error: 'Design JSX execution requires a browser.' }
  const limits = resolveDesignJSXLimits(overrides)
  if (new TextEncoder().encode(source).byteLength > limits.sourceBytes)
    return { ok: false, error: 'Design JSX source is too large.' }
  try {
    const { code, lineOffsets } = transformDesignJSXProgram(source)
    const roots = validateDesignJSXOutput(await run(code, limits), limits)
    return { ok: true, roots, lineOffsets }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
