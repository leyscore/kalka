<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'

import type { ProjectDecision, ProjectDecisionSource } from '@kalka/scene-graph'
import { useI18n, useProjectMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { projectPanel } from '@/theme/panel/project'

import ProjectText from './ProjectText.vue'
import ProjectUndo from './ProjectUndo.vue'

/**
 * The decision journal, newest first: what was kept, what was set aside, and why. An entry about
 * artboards shows them on a click; a why can be added afterwards.
 */
const {
  decisions,
  removed = false,
  exists
} = defineProps<{
  decisions: readonly ProjectDecision[]
  /** A decision was just removed and can be put back. */
  removed?: boolean
  /** Whether a decision's artboards are still in the document, to offer showing them. */
  exists: (nodeIds: readonly string[]) => boolean
}>()
const emit = defineEmits<{
  note: [text: string]
  explain: [id: string, why: string]
  reveal: [nodeIds: string[]]
  remove: [id: string]
  undo: []
}>()

const m = useProjectMessages()
const { locale } = useI18n()
const styles = projectPanel()
const draft = ref('')
/** The entry whose why is being written for the first time. */
const explaining = ref<string | null>(null)
const whyFields = useTemplateRef<{ focus: () => void }[]>('why')

const day = computed(
  () => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short' })
)

const SOURCE_LABELS = computed<Record<ProjectDecisionSource, string>>(() => ({
  versions: m.value.sourceVersions,
  review: m.value.sourceReview,
  compare: m.value.sourceCompare,
  agent: m.value.sourceAgent,
  person: m.value.sourcePerson
}))

function note(): void {
  if (!draft.value.trim()) return
  emit('note', draft.value)
  draft.value = ''
}

async function startExplaining(id: string): Promise<void> {
  explaining.value = id
  await nextTick()
  whyFields.value?.[0]?.focus()
}

/** The title says what was decided; a decision noted by hand is its own title, said once. */
function showsChosen(decision: ProjectDecision): boolean {
  return decision.chosen !== decision.title
}
</script>

<template>
  <section :class="styles.group()" data-test-id="project-decisions">
    <h4 :class="styles.heading()">
      {{ m.decisions }}
      <span v-if="decisions.length" :class="styles.count()">{{ decisions.length }}</span>
    </h4>
    <ProjectUndo v-if="removed" :text="m.decisionRemoved" @undo="emit('undo')" />
    <div :class="styles.card()">
      <p v-if="decisions.length === 0" :class="styles.hint()">{{ m.decisionsEmpty }}</p>
      <article
        v-for="decision in decisions"
        :key="decision.id"
        :class="styles.entry()"
        data-slot="project-decision"
      >
        <div :class="styles.entryHead()">
          <span :class="styles.entrySource()">{{ SOURCE_LABELS[decision.source] }}</span>
          <span>
            <template v-if="decision.by">{{ decision.by }}, </template>
            <time :datetime="new Date(decision.at).toISOString()">{{
              day.format(decision.at)
            }}</time>
          </span>
        </div>
        <div :class="styles.entryTitle()">{{ decision.title }}</div>
        <div v-if="showsChosen(decision)" :class="styles.entryLine()">
          <span :class="styles.entryKey()">{{ m.kept }}</span>
          <span :class="styles.entryValue()">{{ decision.chosen }}</span>
        </div>
        <div v-if="decision.rejected.length" :class="styles.entryLine()">
          <span :class="styles.entryKey()">{{ m.setAside }}</span>
          <span :class="styles.entryAside()">{{ decision.rejected.join(', ') }}</span>
        </div>
        <div v-if="decision.why || explaining === decision.id" :class="styles.entryLine()">
          <span :class="styles.entryKey()">{{ m.why }}</span>
          <ProjectText
            ref="why"
            :value="decision.why ?? ''"
            :label="m.why"
            :placeholder="m.whyPlaceholder"
            :class="styles.rowInput()"
            @commit="emit('explain', decision.id, $event)"
            @done="explaining = null"
          />
        </div>
        <button
          v-else
          type="button"
          :class="[styles.pill(), styles.addWhy()]"
          @click="startExplaining(decision.id)"
        >
          <icon-hugeicons-plus-sign class="size-3" />
          {{ m.addWhy }}
        </button>
        <div :class="styles.entryActions()">
          <IconButton
            v-if="exists(decision.nodeIds)"
            :label="m.showArtboard"
            :class="styles.action()"
            @click="emit('reveal', decision.nodeIds)"
          >
            <icon-hugeicons-arrow-up-right-01 class="size-3" />
          </IconButton>
          <IconButton
            :label="m.removeDecision"
            :class="styles.action()"
            @click="emit('remove', decision.id)"
          >
            <icon-hugeicons-delete-02 class="size-3" />
          </IconButton>
        </div>
      </article>
      <form :class="styles.composer()" @submit.prevent="note">
        <icon-hugeicons-plus-sign class="size-3 shrink-0" />
        <input
          v-model="draft"
          data-test-id="project-decision-input"
          :aria-label="m.noteDecision"
          :placeholder="m.noteDecisionPlaceholder"
          :class="styles.composerInput()"
        />
        <button v-if="draft.trim()" type="submit" :class="styles.pill()">{{ m.add }}</button>
      </form>
    </div>
  </section>
</template>
