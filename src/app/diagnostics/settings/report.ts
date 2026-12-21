import { diagnosticsEnvironment } from '../environment'
import { diagnostics } from '../recorder'
import { saveDiagnosticsReport } from '../save'

type ReportOutcome = 'cleared' | 'copied' | 'copyFailed' | 'saveFailed'

/** What Settings › Diagnostics does with the recorded events, each telling how it went. */
export function useDiagnosticsReport(tell: (outcome: ReportOutcome) => void) {
  return {
    async clear(): Promise<void> {
      await diagnostics.clear()
      tell('cleared')
    },
    async copy(): Promise<void> {
      const report = await diagnostics.export(diagnosticsEnvironment())
      const copied = await navigator.clipboard.writeText(report).then(
        () => true,
        () => false
      )
      tell(copied ? 'copied' : 'copyFailed')
    },
    /** Says nothing when it works: the system's own save dialog already did. */
    async save(): Promise<void> {
      await saveDiagnosticsReport().catch(() => tell('saveFailed'))
    }
  }
}
