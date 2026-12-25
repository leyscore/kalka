<script setup lang="ts">
import { nextTick, ref } from 'vue'

import type { ProjectSection } from '@kalka/scene-graph'
import { useProjectMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import ReorderList from '@/components/ui/list/ReorderList.vue'
import { projectPanel } from '@/theme/panel/project'
import { projectPlan } from '@/theme/panel/project-plan'

import PlanName from './PlanName.vue'

/** The sections of a page, from top to bottom: renamed in place, dragged, added at the end. */
const { sections } = defineProps<{ sections: readonly ProjectSection[] }>()
const emit = defineEmits<{
  add: [name: string]
  rename: [id: string, name: string]
  remove: [id: string]
  move: [id: string, index: number]
}>()

const m = useProjectMessages()
const panel = projectPanel()
const styles = projectPlan()
const draft = ref('')

function add(): void {
  if (!draft.value.trim()) return
  emit('add', draft.value)
  draft.value = ''
}

/** Alt with an arrow moves a section, and what is typed stays under the cursor. */
async function step(event: KeyboardEvent, id: string, by: -1 | 1): Promise<void> {
  const index = sections.findIndex((section) => section.id === id) + by
  if (index < 0 || index >= sections.length) return
  const field = event.target
  emit('move', id, index)
  await nextTick()
  if (field instanceof HTMLElement) field.focus()
}
</script>

<template>
  <div :class="styles.sections()">
    <ReorderList
      v-slot="{ item }"
      :items="sections"
      :row-class="styles.section()"
      @move="(id, index) => emit('move', id, index)"
    >
      <div
        :class="styles.sectionRow()"
        data-slot="project-section"
        @keydown.alt.up.prevent="step($event, item.id, -1)"
        @keydown.alt.down.prevent="step($event, item.id, 1)"
      >
        <icon-hugeicons-drag-drop-vertical :class="styles.grip()" aria-hidden="true" />
        <PlanName
          :value="item.name"
          :label="m.section"
          :class="styles.sectionName()"
          @rename="emit('rename', item.id, $event)"
          @clear="emit('remove', item.id)"
        />
        <IconButton
          :label="m.removeSection"
          :class="styles.sectionRemove()"
          @click="emit('remove', item.id)"
        >
          <icon-hugeicons-delete-02 class="size-3" />
        </IconButton>
      </div>
    </ReorderList>
    <form :class="styles.composer()" @submit.prevent="add">
      <icon-hugeicons-plus-sign class="size-3 shrink-0" />
      <input
        v-model="draft"
        :aria-label="m.addSection"
        :placeholder="m.addSection"
        :class="panel.composerInput()"
      />
      <button v-if="draft.trim()" type="submit" :class="panel.pill()">{{ m.add }}</button>
    </form>
  </div>
</template>
