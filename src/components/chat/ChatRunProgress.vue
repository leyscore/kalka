<script setup lang="ts">
import { computed, ref } from 'vue'

import { useI18n } from '@kalka/vue'

import { clockFace, compactTokens } from '@/app/ai/chat/progress/estimate'
import type { RunProgress } from '@/app/ai/chat/progress/live'
import type { ToolPhase } from '@/app/ai/chat/tool-calls/phase'
import { chatProgressTheme } from '@/theme/chat/progress'

/** Under this much time before the limit, the countdown turns to a warning. */
const LIMIT_SOON_MS = 30_000

const { progress } = defineProps<{ progress: RunProgress }>()
const { ai, locale } = useI18n()
const ui = chatProgressTheme()
const open = ref(false)

const phaseNames = computed<Record<ToolPhase, string>>(() => ({
  ask: ai.value.stepAsk,
  references: ai.value.stepReferences,
  style: ai.value.stepStyle,
  check: ai.value.stepCheck,
  read: ai.value.stepRead,
  build: ai.value.stepBuild
}))
const activity = computed(() =>
  progress.phase ? phaseNames.value[progress.phase] : ai.value.runWorking
)
const tokens = computed(() =>
  progress.tokens === null
    ? null
    : ai.value.runTokens({ tokens: compactTokens(progress.tokens, locale.value) })
)
const remaining = computed(() => {
  const ms = progress.remaining
  if (ms === null) return null
  if (ms < 60_000) return ai.value.runRemainingSoon
  return ai.value.runRemainingMinutes({ minutes: Math.round(ms / 60_000) })
})

const clock = computed(() => {
  const elapsed = clockFace(progress.elapsed)
  if (progress.limitLeft === null) return elapsed
  return `${elapsed} / ${clockFace(progress.elapsed + progress.limitLeft)}`
})
const clockLabel = computed(() => {
  const elapsed = ai.value.runElapsed({ time: clockFace(progress.elapsed) })
  if (progress.limitLeft === null) return elapsed
  return `${elapsed}, ${ai.value.runLimitLeft({ time: clockFace(progress.limitLeft) })}`
})

type SectionState = 'done' | 'current' | 'planned'
const sections = computed(() => {
  const list = progress.sections ?? []
  const current = list.findIndex((section) => !section.done)
  return list.map((section, index) => {
    let state: SectionState = 'planned'
    if (section.done) state = 'done'
    else if (index === current) state = 'current'
    return { key: `${index}:${section.name}`, name: section.name, state }
  })
})
const done = computed(() => sections.value.filter((section) => section.state === 'done').length)
const stateLabels = computed<Record<SectionState, string>>(() => ({
  done: ai.value.runSectionBuilt,
  current: ai.value.runSectionBuilding,
  planned: ai.value.runSectionPlanned
}))
</script>

<template>
  <section
    :class="ui.root()"
    :aria-label="ai.runProgress"
    data-test-id="chat-run-progress"
    aria-live="off"
  >
    <div :class="ui.head()">
      <span :class="ui.star()" aria-hidden="true" />
      <span :class="ui.activity()" data-slot="chat-run-activity">
        {{ activity }}
        <span v-if="progress.currentSection" :class="ui.section()">
          · {{ progress.currentSection }}</span
        >
      </span>
      <span :class="ui.figures()">
        <!-- With a time limit the clock reads against it, such as 1:38 / 2:00. -->
        <span
          :class="ui.limit()"
          :data-soon="progress.limitLeft !== null && progress.limitLeft < LIMIT_SOON_MS"
          :aria-label="clockLabel"
          data-slot="chat-run-elapsed"
          >{{ clock }}</span
        >
        <template v-if="tokens">
          <span :class="ui.dot()" aria-hidden="true">·</span>
          <span data-slot="chat-run-tokens">{{ tokens }}</span>
        </template>
      </span>
    </div>
    <template v-if="sections.length">
      <div :class="ui.sections()">
        <button
          type="button"
          :class="ui.toggle()"
          :aria-expanded="open"
          data-slot="chat-run-sections-toggle"
          @click="open = !open"
        >
          <span :class="ui.bar()" aria-hidden="true">
            <span
              v-for="section in sections"
              :key="section.key"
              :class="ui.segment()"
              :data-state="section.state"
            />
          </span>
          <span :class="ui.count()">
            {{ ai.runSectionsDone({ done, total: sections.length }) }}
            <template v-if="remaining"> · {{ remaining }}</template>
          </span>
          <icon-hugeicons-chevron-down :class="ui.chevron()" :data-open="open" aria-hidden="true" />
        </button>
      </div>
      <ul v-if="open" :class="ui.list()" data-slot="chat-run-sections">
        <li
          v-for="section in sections"
          :key="section.key"
          :class="ui.item()"
          :data-state="section.state"
        >
          <span
            :class="ui.mark()"
            :data-state="section.state"
            role="img"
            :aria-label="stateLabels[section.state]"
          >
            <icon-hugeicons-tick-02
              v-if="section.state === 'done'"
              :class="ui.markIcon()"
              aria-hidden="true"
            />
            <span v-else-if="section.state === 'current'" :class="ui.markDot()" />
          </span>
          <span :class="ui.itemName()">{{ section.name }}</span>
        </li>
      </ul>
    </template>
  </section>
</template>
