<script setup lang="ts">
import { computed } from 'vue'

import { hasBrief, type ProjectBrief } from '@kalka/scene-graph'
import { useProjectMessages } from '@kalka/vue'

import { projectPanel } from '@/theme/panel/project'

import ProjectText from './ProjectText.vue'

/** The brief: for whom, which problem, what goal. Empty, it offers to fill it in with the agent. */
const { brief, aiAvailable } = defineProps<{ brief: ProjectBrief; aiAvailable: boolean }>()
const emit = defineEmits<{ set: [field: keyof ProjectBrief, value: string]; agent: [] }>()

const m = useProjectMessages()
const styles = projectPanel()

const fields = computed(() => [
  {
    key: 'audience' as const,
    label: m.value.briefAudience,
    placeholder: m.value.briefAudiencePlaceholder
  },
  {
    key: 'problem' as const,
    label: m.value.briefProblem,
    placeholder: m.value.briefProblemPlaceholder
  },
  { key: 'goal' as const, label: m.value.briefGoal, placeholder: m.value.briefGoalPlaceholder }
])
</script>

<template>
  <section :class="styles.group()" data-test-id="project-brief">
    <h4 :class="styles.heading()">
      {{ m.brief }}
    </h4>
    <div :class="styles.card()">
      <label v-for="field in fields" :key="field.key" :class="styles.field()">
        <span :class="styles.label()">{{ field.label }}</span>
        <ProjectText
          :value="brief[field.key]"
          :placeholder="field.placeholder"
          :class="styles.textarea()"
          :data-test-id="`project-brief-${field.key}`"
          @commit="emit('set', field.key, $event)"
        />
      </label>
    </div>
    <button
      v-if="aiAvailable && !hasBrief(brief)"
      type="button"
      data-test-id="project-brief-agent"
      :class="[styles.pill(), styles.agent()]"
      @click="emit('agent')"
    >
      <icon-hugeicons-sparkles class="size-3" />
      {{ m.fillWithAgent }}
    </button>
  </section>
</template>
