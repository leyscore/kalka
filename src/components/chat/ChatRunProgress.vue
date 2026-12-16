<script setup lang="ts">
import { computed, ref } from 'vue'

import { useI18n } from '@kalka/vue'

import { useRunProgressLabels, type SectionState } from '@/app/ai/chat/progress/labels'
import type { RunProgress } from '@/app/ai/chat/progress/live'
import IconButton from '@/components/ui/button/IconButton.vue'
import { chatProgressTheme } from '@/theme/chat/progress'

const {
  progress,
  floatable = false,
  floating = false
} = defineProps<{
  progress: RunProgress
  /** Whether the progress can float over other windows: the desktop app only. */
  floatable?: boolean
  floating?: boolean
}>()
const emit = defineEmits<{ float: [] }>()
const { ai } = useI18n()
const ui = chatProgressTheme()
const open = ref(false)

const { activity, tokens, remaining, clock, clockLabel, sections, done, soon } =
  useRunProgressLabels(() => progress)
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
          {{ progress.currentSection }}</span
        >
      </span>
      <span :class="ui.figures()">
        <!-- With a time limit the clock reads against it, such as 1:38 / 2:00. -->
        <span
          :class="ui.limit()"
          :data-soon="soon"
          :aria-label="clockLabel"
          data-slot="chat-run-elapsed"
          >{{ clock }}</span
        >
        <template v-if="tokens">
          <span data-slot="chat-run-tokens">{{ tokens }}</span>
        </template>
        <IconButton
          v-if="floatable"
          :label="floating ? ai.runUnfloat : ai.runFloat"
          :active="floating"
          :aria-pressed="floating"
          :class="ui.float()"
          data-test-id="chat-run-float"
          @click="emit('float')"
        >
          <icon-hugeicons-picture-in-picture-on v-if="floating" aria-hidden="true" />
          <icon-hugeicons-picture-in-picture v-else aria-hidden="true" />
        </IconButton>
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
            <span v-if="remaining" :class="ui.remaining()">{{ remaining }}</span>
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
