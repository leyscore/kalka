import { computed, toValue, type MaybeRefOrGetter } from 'vue'

import { useI18n } from '@kalka/vue'

import type { ToolPhase } from '@/app/ai/chat/tool-calls/phase'

import { clockFace, compactTokens } from './estimate'
import type { RunProgress } from './live'

/** Under this much time before the limit, the countdown turns to a warning. */
export const LIMIT_SOON_MS = 30_000

export type SectionState = 'done' | 'current' | 'planned'

export interface SectionRow {
  key: string
  name: string
  state: SectionState
}

/**
 * The words a running reply is shown with, in the chat and outside the app alike: what the agent
 * is doing, its clock, its tokens, its sections and about how long is left.
 */
export function useRunProgressLabels(progress: MaybeRefOrGetter<RunProgress>) {
  const { ai, locale } = useI18n()

  const phaseNames = computed<Record<ToolPhase, string>>(() => ({
    ask: ai.value.stepAsk,
    references: ai.value.stepReferences,
    style: ai.value.stepStyle,
    check: ai.value.stepCheck,
    read: ai.value.stepRead,
    build: ai.value.stepBuild
  }))
  const activity = computed(() => {
    const { phase } = toValue(progress)
    return phase ? phaseNames.value[phase] : ai.value.runWorking
  })
  const tokens = computed(() => {
    const value = toValue(progress).tokens
    return value === null
      ? null
      : ai.value.runTokens({ tokens: compactTokens(value, locale.value) })
  })
  const remaining = computed(() => {
    const ms = toValue(progress).remaining
    if (ms === null) return null
    if (ms < 60_000) return ai.value.runRemainingSoon
    return ai.value.runRemainingMinutes({ minutes: Math.round(ms / 60_000) })
  })
  const clock = computed(() => {
    const { elapsed, limitLeft } = toValue(progress)
    const face = clockFace(elapsed)
    if (limitLeft === null) return face
    return `${face} / ${clockFace(elapsed + limitLeft)}`
  })
  const clockLabel = computed(() => {
    const { elapsed, limitLeft } = toValue(progress)
    const label = ai.value.runElapsed({ time: clockFace(elapsed) })
    if (limitLeft === null) return label
    return `${label}, ${ai.value.runLimitLeft({ time: clockFace(limitLeft) })}`
  })
  const soon = computed(() => {
    const { limitLeft } = toValue(progress)
    return limitLeft !== null && limitLeft < LIMIT_SOON_MS
  })
  const sections = computed<SectionRow[]>(() => {
    const list = toValue(progress).sections ?? []
    const current = list.findIndex((section) => !section.done)
    return list.map((section, index) => {
      let state: SectionState = 'planned'
      if (section.done) state = 'done'
      else if (index === current) state = 'current'
      return { key: `${index}:${section.name}`, name: section.name, state }
    })
  })
  const done = computed(() => sections.value.filter((section) => section.state === 'done').length)
  const sectionCount = computed(() =>
    sections.value.length > 0
      ? ai.value.runSectionsDone({ done: done.value, total: sections.value.length })
      : null
  )

  return { activity, tokens, remaining, clock, clockLabel, soon, sections, done, sectionCount }
}
