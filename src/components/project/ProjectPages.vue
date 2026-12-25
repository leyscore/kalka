<script setup lang="ts">
import { computed } from 'vue'

import type { ProjectMemory } from '@kalka/scene-graph'
import { useProjectMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { useProjectPlan } from '@/app/project/plan/use'
import IconButton from '@/components/ui/button/IconButton.vue'
import { projectPanel } from '@/theme/panel/project'
import { projectPlan } from '@/theme/panel/project-plan'

import PlanEditor from './plan/PlanEditor.vue'

/**
 * The pages planned, and what is drawn of them. A page on the canvas is shown at a click; one
 * that is not yet there can be drawn by the agent or begun as an empty screen.
 */
const { memory, aiAvailable } = defineProps<{ memory: ProjectMemory; aiAvailable: boolean }>()

const m = useProjectMessages()
const store = useEditorStore()
const plan = useProjectPlan(store)
const { drawn, missing } = plan
const panel = projectPanel()
const styles = projectPlan()

const source = computed(() => ({
  name: store.state.documentName === 'Untitled' ? '' : store.state.documentName,
  kind: memory.kind,
  brief: memory.brief
}))
const drawLabel = computed(() =>
  missing.value.length === memory.pages.length
    ? m.value.drawAllPages
    : m.value.drawMissingPages(missing.value.length)
)
</script>

<template>
  <section :class="panel.group()" data-test-id="project-pages">
    <h4 :class="panel.heading()">
      {{ m.pages }}
      <span v-if="memory.pages.length" :class="panel.count()">{{ memory.pages.length }}</span>
    </h4>
    <PlanEditor
      :pages="memory.pages"
      :source="source"
      :ai-available="aiAvailable"
      @change="plan.change"
    >
      <template #actions="{ page }">
        <IconButton
          v-if="drawn.has(page.id)"
          :label="m.showPage"
          :class="styles.drawn()"
          @click="plan.reveal(page)"
        >
          <icon-hugeicons-arrow-up-right-01 class="size-3" />
        </IconButton>
        <template v-else>
          <IconButton
            v-if="aiAvailable"
            :label="m.drawPage"
            :class="styles.action()"
            @click="plan.draw([page])"
          >
            <icon-hugeicons-sparkles class="size-3" />
          </IconButton>
          <IconButton :label="m.placeScreen" :class="styles.action()" @click="plan.place(page)">
            <icon-hugeicons-square-dashed class="size-3" />
          </IconButton>
        </template>
      </template>
      <template #foot>
        <button
          v-if="aiAvailable && missing.length"
          type="button"
          :class="panel.pill()"
          @click="plan.draw(missing)"
        >
          <icon-hugeicons-paint-brush-01 class="size-3" />
          {{ drawLabel }}
        </button>
      </template>
    </PlanEditor>
  </section>
</template>
