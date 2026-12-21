import { useLocalStorage } from '@vueuse/core'
import { clamp } from 'es-toolkit'
import { readonly, ref } from 'vue'

/** How many events this device keeps, the latest ones. Any number within the limits will do. */
export type DiagnosticsRetention = number

export const DIAGNOSTICS_RETENTION_MIN = 50
export const DIAGNOSTICS_RETENTION_DEFAULT: DiagnosticsRetention = 500
export const DIAGNOSTICS_RETENTION_MAX = 20_000

/** The numbers Settings offers before a person types their own. */
export const diagnosticsRetentionPresets = [100, DIAGNOSTICS_RETENTION_DEFAULT, 1000] as const

/** Brings a stored or typed number within the limits; what is no number gives the default. */
export function resolveDiagnosticsRetention(entered: unknown): DiagnosticsRetention {
  // Blank text would count as 0, and so as the fewest events rather than as no answer.
  const count = typeof entered === 'string' && entered.trim() ? Number(entered) : entered
  if (typeof count !== 'number' || !Number.isFinite(count)) return DIAGNOSTICS_RETENTION_DEFAULT
  return clamp(Math.round(count), DIAGNOSTICS_RETENTION_MIN, DIAGNOSTICS_RETENTION_MAX)
}

const diagnosticsEnabled = useLocalStorage('kalka:diagnostics-enabled', true)
const usageEnabled = useLocalStorage('kalka:usage-enabled', true)
const diagnosticsRetention = useLocalStorage<DiagnosticsRetention>(
  'kalka:diagnostics-retention',
  DIAGNOSTICS_RETENTION_DEFAULT,
  { serializer: { read: resolveDiagnosticsRetention, write: String } }
)

export const isDiagnosticsEnabled = () => diagnosticsEnabled.value
export const isUsageEnabled = () => usageEnabled.value
export const getDiagnosticsRetention = () => diagnosticsRetention.value

/** The recorder reads the settings above, so it is loaded only once something needs it. */
async function recorded() {
  const { diagnostics } = await import('./recorder')
  return diagnostics
}

export async function pruneDiagnostics(kept: DiagnosticsRetention): Promise<void> {
  const diagnostics = await recorded()
  await diagnostics.prune(kept)
}

const diagnosticsCount = ref(0)
const diagnosticsSize = ref(0)

/** Counts what is kept, and how long it is once written out. */
async function refreshDiagnosticsStats(): Promise<void> {
  const diagnostics = await recorded()
  const events = await diagnostics.list()
  diagnosticsCount.value = events.length
  diagnosticsSize.value = JSON.stringify(events).length
}

export function useDiagnosticsSettings() {
  return {
    diagnosticsEnabled,
    usageEnabled,
    diagnosticsRetention,
    diagnosticsCount: readonly(diagnosticsCount),
    diagnosticsSize: readonly(diagnosticsSize),
    refreshDiagnosticsStats
  }
}
