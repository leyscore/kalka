import type { diagnosticsMessages } from '@kalka/vue'

import type { EditorPreparationKind } from '@/app/editor/preparation/types'

import { DURATION_BUCKETS, isDiagnosticEventName, type DiagnosticEventName } from './catalog'
import type { DiagnosticAttributes, DiagnosticEvent } from './types'

/** Settings › Diagnostics in the person's language. */
export type DiagnosticLabels = ReturnType<typeof diagnosticsMessages.get>

/** An event as a row of Settings › Diagnostics, which unfolds to all that was written down. */
export interface DiagnosticEventSummary extends Pick<
  DiagnosticEvent,
  'id' | 'timestamp' | 'category' | 'level'
> {
  label: string
  /** The line under the label, such as how long it took or why it failed. */
  detail: string | null
  fields: [name: string, value: string][]
  stack: string | null
}

/**
 * The facts of a stored event. An older version may have written it, so none is sure to be there:
 * each is read as the text to show, null when there is none.
 */
function reader(attributes: DiagnosticAttributes) {
  return (name: string): string | null => attributes[name]?.toString() || null
}
type Read = ReturnType<typeof reader>

const UNKNOWN = '?'

/** Why something failed: the error's name and words, or its code when it has neither. */
function reason(read: Read): string | null {
  const said = [read('errorName'), read('message')].filter((part) => part !== null)
  return said.length > 0 ? said.join(': ') : read('errorCode')
}

const PREPARATIONS: Record<EditorPreparationKind, (say: DiagnosticLabels) => string> = {
  'document-open': (say) => say.preparationDocumentOpen,
  'document-reload': (say) => say.preparationDocumentReload,
  'recovery-restore': (say) => say.preparationRecoveryRestore,
  'storage-open': (say) => say.preparationStorageOpen,
  'page-switch': (say) => say.preparationPageSwitch,
  'font-retry': (say) => say.preparationFontRetry,
  'dom-import': (say) => say.preparationDomImport,
  'claude-design-import': (say) => say.preparationClaudeDesignImport,
  'demo-load': (say) => say.preparationDemoLoad
}

function preparationName(kind: string | null, say: DiagnosticLabels): string {
  if (kind === null) return UNKNOWN
  const known = Object.entries(PREPARATIONS).find(([name]) => name === kind)
  return known ? known[1](say) : kind
}

function preparationEnd(read: Read, say: DiagnosticLabels): string {
  const bucket = read('durationBucket')
  const duration = DURATION_BUCKETS.find(({ name }) => name === bucket)?.shown ?? bucket ?? UNKNOWN
  const outcome = read('outcome')
  if (outcome === 'failed') {
    return say.preparationFailed({ code: read('failureCode') ?? UNKNOWN, duration })
  }
  if (outcome === 'cancelled') {
    return say.preparationCancelled({ reason: read('cancellationReason') ?? UNKNOWN, duration })
  }
  return say.preparationCompleted({ duration })
}

/** What became of a tool call: how long it took, or what broke in Kalka when it did. */
function toolEnd(read: Read, say: DiagnosticLabels): string | null {
  if (read('message')) return reason(read)
  const took = read('durationMs')
  return took && say.durationMs({ ms: Math.round(Number(took)) })
}

type Words = Pick<DiagnosticEventSummary, 'label' | 'detail'>

const WORDS: Record<DiagnosticEventName, (read: Read, say: DiagnosticLabels) => Words> = {
  'model.step.completed': (read, say) => ({
    label: say.modelStep({ model: read('model') ?? UNKNOWN }),
    detail: say.modelStepTokens({
      input: read('inputTokens') ?? UNKNOWN,
      output: read('outputTokens') ?? UNKNOWN
    })
  }),
  'tool.completed': (read, say) => {
    const named = read('failed') === 'true' ? say.toolFailed : say.toolCompleted
    return { label: named({ tool: read('tool') ?? UNKNOWN }), detail: toolEnd(read, say) }
  },
  'editor.preparation.finished': (read, say) => ({
    label: preparationName(read('kind'), say),
    detail: preparationEnd(read, say)
  }),
  'runtime.error': (read, say) => ({
    label: say.runtimeError({ name: read('errorName') ?? 'Error' }),
    detail: read('message')
  }),
  'chat.completed': (read, say) => ({ label: say.chatCompleted, detail: read('finishReason') }),
  'chat.stopped': (_read, say) => ({ label: say.chatStopped, detail: null }),
  'chat.failed': (read, say) => ({ label: say.chatFailed, detail: reason(read) }),
  'document.operation.failed': (read, say) => ({
    label: say.documentFailed,
    detail: reason(read)
  }),
  'storage.operation.failed': (read, say) => ({ label: say.storageFailed, detail: reason(read) }),
  'mcp.connection.failed': (read, say) => ({ label: say.mcpFailed, detail: reason(read) }),
  'acp.transport.failed': (read, say) => ({ label: say.acpFailed, detail: reason(read) })
}

/** Puts an event into words; one that no version records any more goes by its own name. */
export function summarizeDiagnosticEvent(
  { id, timestamp, category, level, name, attributes, durationMs, runId }: DiagnosticEvent,
  say: DiagnosticLabels
): DiagnosticEventSummary {
  const read = reader(attributes)
  const words = isDiagnosticEventName(name) ? WORDS[name](read, say) : { label: name, detail: null }
  const facts = {
    ...attributes,
    stack: null,
    ...(durationMs !== undefined && { durationMs }),
    runId: runId ?? null
  }
  const readFact = reader(facts)
  return {
    id,
    timestamp,
    category,
    level,
    ...words,
    fields: Object.keys(facts).flatMap((fact) => {
      const value = readFact(fact)
      return value === null ? [] : [[fact, value]]
    }),
    stack: read('stack')
  }
}
