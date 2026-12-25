<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useProjectMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { useProjectMemory } from '@/app/project/memory'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import Tip from '@/components/ui/overlay/Tip.vue'
import { projectKnowledgeLine } from '@/theme/panel/project'

/**
 * The line above the conversation that says what Kalka knows about the project, as
 * “Kalka knows: brief, 12 rules and 5 decisions”, and opens the Project panel. With nothing known
 * yet, it offers to tell Kalka about the project.
 */
const m = useProjectMessages()
const { locale } = useI18n()
const store = useEditorStore()
const { knowledge } = useProjectMemory(store)
const { show } = useLeftPanel()
const styles = projectKnowledgeLine()

const items = computed(() => {
  const known = knowledge.value
  return [
    known.brief ? m.value.knowsBrief : null,
    known.pages > 0 ? m.value.knowsPages(known.pages) : null,
    known.rules > 0 ? m.value.knowsRules(known.rules) : null,
    known.decisions > 0 ? m.value.knowsDecisions(known.decisions) : null
  ].filter((item): item is string => item !== null)
})

/** Written as a sentence (“brief, 3 rules and 2 decisions”), never with separator dots. */
const list = computed(() =>
  new Intl.ListFormat(locale.value, { type: 'conjunction' }).format(items.value)
)
</script>

<template>
  <div :class="styles.frame()">
    <Tip as-child :label="m.openProject" side="bottom">
      <button
        type="button"
        data-test-id="project-knowledge"
        :data-empty="items.length === 0 || undefined"
        :class="styles.root()"
        @click="show('instructions')"
      >
        <icon-hugeicons-book-open-01 :class="styles.icon()" />
        <span v-if="items.length" :class="styles.text()">
          <span :class="styles.prefix()">{{ m.knows }} </span
          ><span :class="styles.strong()">{{ list }}</span>
        </span>
        <span v-else :class="styles.text()">{{ m.knowsNothing }}</span>
      </button>
    </Tip>
  </div>
</template>
