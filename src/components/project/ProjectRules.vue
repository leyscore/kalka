<script setup lang="ts">
import { ref } from 'vue'

import type { ProjectRule } from '@kalka/scene-graph'
import { useProjectMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { projectPanel } from '@/theme/panel/project'

import ProjectText from './ProjectText.vue'
import ProjectUndo from './ProjectUndo.vue'

/** The rules: one line each, edited in place, added from the line under them. */
const { rules, removed = false } = defineProps<{
  rules: readonly ProjectRule[]
  /** A rule was just removed and can be put back. */
  removed?: boolean
}>()
const emit = defineEmits<{
  add: [text: string]
  edit: [id: string, text: string]
  remove: [id: string]
  undo: []
}>()

const m = useProjectMessages()
const styles = projectPanel()
const draft = ref('')

function add(): void {
  if (!draft.value.trim()) return
  emit('add', draft.value)
  draft.value = ''
}
</script>

<template>
  <section :class="styles.group()" data-test-id="project-rules">
    <h4 :class="styles.heading()">
      <icon-hugeicons-license class="size-3" />
      {{ m.rules }}
      <span v-if="rules.length" :class="styles.count()">{{ rules.length }}</span>
    </h4>
    <ProjectUndo v-if="removed" :text="m.ruleRemoved" @undo="emit('undo')" />
    <p v-if="rules.length === 0" :class="styles.hint()">{{ m.rulesHint }}</p>
    <div v-for="rule in rules" :key="rule.id" :class="styles.row()" data-slot="project-rule">
      <span aria-hidden="true" :class="styles.bullet()" />
      <ProjectText
        :value="rule.text"
        :label="m.editRule"
        single
        :class="styles.rowInput()"
        @commit="emit('edit', rule.id, $event)"
      />
      <IconButton :label="m.removeRule" :class="styles.action()" @click="emit('remove', rule.id)">
        <icon-hugeicons-delete-02 class="size-3" />
      </IconButton>
    </div>
    <form :class="styles.composer()" @submit.prevent="add">
      <icon-hugeicons-plus-sign class="size-3 shrink-0" />
      <input
        v-model="draft"
        data-test-id="project-rule-input"
        :aria-label="m.addRule"
        :placeholder="m.addRulePlaceholder"
        :class="styles.composerInput()"
      />
      <button v-if="draft.trim()" type="submit" :class="styles.pill()">{{ m.add }}</button>
    </form>
  </section>
</template>
