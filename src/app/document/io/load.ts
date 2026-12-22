import { describeDiagnosticError, recordDocumentFailure } from '@/app/diagnostics'
import type { EditorPreparationHandle } from '@/app/editor/preparation/types'
import { toast } from '@/app/shell/ui'

/** How a load ended. A stopped one was cancelled, such as by closing its tab. */
export type LoadOutcome = { status: 'loaded' } | { status: 'stopped' | 'failed'; error: unknown }

export interface LoadReport {
  operation: 'open' | 'import'
  format: Parameters<typeof recordDocumentFailure>[0]['format']
  /** What the person is told when it fails. */
  say: (error: string) => string
}

/** Carries out a document's load to its end, and reports one that fails, once, everywhere. */
export async function carryOutLoad(
  load: EditorPreparationHandle,
  { operation, format, say }: LoadReport,
  work: () => Promise<void>
): Promise<LoadOutcome> {
  try {
    await work()
  } catch (error) {
    if (load.signal.aborted) return { status: 'stopped', error }
    const facts = describeDiagnosticError(error)
    const message = error instanceof Error ? error.message : String(error)
    load.fail({ code: 'decode-failed', message, retryable: facts.retryable ?? true })
    recordDocumentFailure({ operation, format, ...facts })
    console.error(`[Document] Could not ${operation} a ${format} document:`, error)
    toast.error(say(message))
    return { status: 'failed', error }
  }
  load.complete()
  return { status: 'loaded' }
}

/** For a caller that must know: what stopped the load or made it fail is thrown on. */
export function assertLoaded(outcome: LoadOutcome): void {
  if (outcome.status !== 'loaded') throw outcome.error
}
