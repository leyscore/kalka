import { useLocalStorage } from '@vueuse/core'
import { clamp } from 'es-toolkit'
import { readonly, shallowRef } from 'vue'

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
  const { diagnostics } = await import('./journal')
  return diagnostics
}

export async function pruneDiagnostics(kept: DiagnosticsRetention): Promise<void> {
  const diagnostics = await recorded()
  await diagnostics.prune(kept)
}

/** How many events are kept, and how long they are once written out. */
const recordedSize = shallowRef({ events: 0, characters: 0 })

async function measureRecorded(): Promise<void> {
  const diagnostics = await recorded()
  const events = await diagnostics.list()
  recordedSize.value = { events: events.length, characters: JSON.stringify(events).length }
}

export function useDiagnosticsSettings() {
  return {
    usageEnabled,
    diagnosticsEnabled,
    diagnosticsRetention,
    recordedSize: readonly(recordedSize),
    measureRecorded
  }
}
