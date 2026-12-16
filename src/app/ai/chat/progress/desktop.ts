import * as v from 'valibot'
import { computed, onScopeDispose, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'

import { useI18n } from '@kalka/vue'

import { call, native } from '@/app/platform/tauri/bridge'
import { IS_TAURI } from '@/constants'

import { useRunProgressLabels } from './labels'
import type { RunProgress } from './live'

/**
 * What the desktop app shows of a running reply outside its window: on the Dock or taskbar icon,
 * in the menu bar or notification area, and in the floating window. The words come ready to show,
 * so the main process never formats or translates anything.
 */
export interface DesktopRunStatus {
  /** What the agent is doing, such as “Building”. */
  title: string
  /** The section it is on, or an empty string. */
  detail: string
  /** Its clock, such as “1:24” or “1:38 / 2:00”. */
  clock: string
  /** Its tokens, such as “12.4K tokens”, or an empty string. */
  tokens: string
  /** Such as “2 of 5 sections”, or an empty string. */
  sections: string
  /** Such as “About 2 min left”, or an empty string. */
  remaining: string
  /** The menu bar's short text, such as “2/5  1:24”. */
  short: string
  /** The share of sections built, from 0 to 1; null while the agent announced none. */
  fraction: number | null
  /** Under 30 seconds before the time limit stops the reply. */
  soon: boolean
  /** The words of the menu the icon opens. */
  menu: { open: string; float: string; unfloat: string; stop: string }
}

const DesktopRunStatusSchema = v.object({
  title: v.string(),
  detail: v.string(),
  clock: v.string(),
  tokens: v.string(),
  sections: v.string(),
  remaining: v.string(),
  short: v.string(),
  fraction: v.nullable(v.number()),
  soon: v.boolean(),
  menu: v.object({ open: v.string(), float: v.string(), unfloat: v.string(), stop: v.string() })
})

/** A status the floating window received, or null when there is none or it does not read. */
export function readDesktopRunStatus(value: unknown): DesktopRunStatus | null {
  const parsed = v.safeParse(DesktopRunStatusSchema, value)
  return parsed.success ? parsed.output : null
}

export const STATUS_CALL = 'agentStatus.update'
export const FLOAT_CALL = 'agentStatus.float'
export const STATUS_EVENT = 'agent-status'
export const STOP_EVENT = 'agent-status:stop'
export const FLOATING_EVENT = 'agent-status:floating'

/**
 * Shows the running reply outside the window on the desktop app, and lets the menu there stop
 * it. `floating` follows whether the floating window is open, which the chat's button toggles.
 */
export function useDesktopRunStatus(progress: MaybeRefOrGetter<RunProgress>, stop: () => void) {
  const floating = ref(false)
  if (!IS_TAURI) return { available: false, floating, toggleFloating: () => undefined }

  const { ai } = useI18n()
  const labels = useRunProgressLabels(progress)
  const status = computed<DesktopRunStatus | null>(() => {
    const current = toValue(progress)
    if (!current.running) return null
    const total = labels.sections.value.length
    return {
      title: labels.activity.value,
      detail: current.currentSection ?? '',
      clock: labels.clock.value,
      tokens: labels.tokens.value ?? '',
      sections: labels.sectionCount.value ?? '',
      remaining: labels.remaining.value ?? '',
      short:
        total > 0 ? `${labels.done.value}/${total}  ${labels.clock.value}` : labels.clock.value,
      fraction: total > 0 ? labels.done.value / total : null,
      soon: labels.soon.value,
      menu: {
        open: ai.value.runShowApp,
        float: ai.value.runFloat,
        unfloat: ai.value.runUnfloat,
        stop: ai.value.stopGenerating
      }
    }
  })

  const send = (value: DesktopRunStatus | null) => {
    call(STATUS_CALL, value).catch(() => undefined)
  }
  watch(status, send, { immediate: true })

  const bridge = native()
  const offStop = bridge.on(STOP_EVENT, () => stop())
  const offFloating = bridge.on(FLOATING_EVENT, (value) => {
    floating.value = value === true
  })
  onScopeDispose(() => {
    offStop()
    offFloating()
    if (status.value) send(null)
  })

  const toggleFloating = () => {
    const next = !floating.value
    floating.value = next
    call(FLOAT_CALL, next).catch(() => undefined)
  }
  return { available: true, floating, toggleFloating }
}
