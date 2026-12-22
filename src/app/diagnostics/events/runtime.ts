import type { AttributesOf } from '../catalog'
import { diagnosticErrorDetails } from '../error'
import { recordDiagnostic } from '../record'

/** Where an error nobody caught surfaced: the window, a promise, or a Vue component. */
export type RuntimeErrorSource = AttributesOf<'runtime.error'>['source']

/**
 * A render loop can fail at every frame, and take turns between two errors: each is written down
 * once per spell, and only so many are told apart.
 */
const SPELL_MS = 2000
const MOST_TOLD_APART = 50
/** When each error was last written down, the oldest first. */
const written = new Map<string, number>()

function isNews(error: string): boolean {
  const now = Date.now()
  for (const [older, at] of written) {
    if (now - at >= SPELL_MS) written.delete(older)
  }
  if (written.has(error)) return false
  const [oldest] = written.keys()
  if (written.size >= MOST_TOLD_APART) written.delete(oldest)
  written.set(error, now)
  return true
}

/** `info` is Vue's hint of where a component failed, such as `render function`. */
export function recordRuntimeError(
  error: unknown,
  source: RuntimeErrorSource,
  info: string | null = null
): void {
  const { retryable: _, ...details } = diagnosticErrorDetails(error)
  if (!isNews(JSON.stringify([source, details]))) return
  recordDiagnostic('runtime.error', { source, ...details, info })
}
