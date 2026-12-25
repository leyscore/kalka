<script setup lang="ts">
import { ref, type VNode } from 'vue'

import { projectPagesFrom, type ProjectPage } from '@kalka/scene-graph'
import { useI18n, useProjectMessages } from '@kalka/vue'

import type { PlanSource } from '@/app/project/plan/suggest'
import ProjectUndo from '@/components/project/ProjectUndo.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import ReorderList from '@/components/ui/list/ReorderList.vue'
import { motionStyles } from '@/theme/motion/styles'
import { projectPanel } from '@/theme/panel/project'
import { projectPlan } from '@/theme/panel/project-plan'

import PlanName from './PlanName.vue'
import PlanSections from './PlanSections.vue'
import { usePageSuggestion } from './usePageSuggestion'
import { usePlanEdits } from './usePlanEdits'

/**
 * The pages of a project with the sections of each, written by hand or suggested from the brief.
 * The New project dialog and the Project panel both edit the plan here; the panel adds what can
 * be done with a page once there is a canvas to draw it on.
 */
const { pages, source, aiAvailable } = defineProps<{
  pages: readonly ProjectPage[]
  /** The brief that pages are suggested from. */
  source: PlanSource
  aiAvailable: boolean
}>()
const emit = defineEmits<{ change: [pages: ProjectPage[]] }>()
defineSlots<{
  /** What can be done with a page, beside the button that removes it. */
  actions?(props: { page: ProjectPage }): VNode[]
  /** Buttons under the list. */
  foot?(): VNode[]
}>()

const m = useProjectMessages()
const { locale } = useI18n()
const panel = projectPanel()
const styles = projectPlan()
const draft = ref('')

const plan = usePlanEdits(
  () => pages,
  (next) => emit('change', next)
)
const { opened, undoable } = plan
const suggestion = usePageSuggestion(
  () => source,
  (suggested) => plan.replace(projectPagesFrom(suggested, pages))
)
const { asking, failure, ready } = suggestion

function add(): void {
  plan.addPage(draft.value)
  draft.value = ''
}

function toggle(id: string): void {
  opened.value = opened.value === id ? null : id
}

function summary({ sections }: ProjectPage): string {
  if (sections.length === 0) return m.value.noSections
  return new Intl.ListFormat(locale.value, { type: 'unit', style: 'short' }).format(
    sections.map(({ name }) => name)
  )
}
</script>

<template>
  <div>
    <ProjectUndo
      v-if="undoable"
      :text="undoable.kind === 'removed' ? m.pageRemoved : m.pagesReplaced"
      @undo="plan.undo"
    />
    <div :class="panel.card()">
      <p v-if="pages.length === 0" :class="panel.hint()">{{ m.pagesHint }}</p>
      <ReorderList
        v-else
        v-slot="{ item: page }"
        :items="pages"
        :class="styles.pages()"
        :row-class="styles.page()"
        @move="plan.movePage"
      >
        <div data-slot="project-page">
          <div :class="styles.head()">
            <button
              type="button"
              :class="styles.toggle()"
              :aria-label="m.sectionsOf({ page: page.name })"
              :aria-expanded="opened === page.id"
              @click="toggle(page.id)"
            >
              <icon-hugeicons-chevron-right
                :class="styles.chevron({ open: opened === page.id })"
                aria-hidden="true"
              />
            </button>
            <PlanName
              :value="page.name"
              :label="m.pageName"
              :class="styles.name()"
              @rename="plan.renamePage(page.id, $event)"
              @clear="plan.removePage(page.id)"
            />
            <div :class="styles.actions()">
              <slot name="actions" :page="page" />
              <IconButton
                :label="m.removePage"
                :class="styles.action()"
                @click="plan.removePage(page.id)"
              >
                <icon-hugeicons-delete-02 class="size-3" />
              </IconButton>
            </div>
            <button
              v-if="opened !== page.id"
              type="button"
              tabindex="-1"
              :class="styles.summary()"
              @click="toggle(page.id)"
            >
              {{ summary(page) }}
            </button>
          </div>
          <PlanSections
            v-if="opened === page.id"
            :sections="page.sections"
            @add="plan.addSection(page.id, $event)"
            @rename="(id, name) => plan.renameSection(page.id, id, name)"
            @remove="plan.removeSection(page.id, $event)"
            @move="(id, index) => plan.moveSection(page.id, id, index)"
          />
        </div>
      </ReorderList>
      <form :class="panel.composer()" @submit.prevent="add">
        <icon-hugeicons-plus-sign class="size-3 shrink-0" />
        <input
          v-model="draft"
          :aria-label="m.addPage"
          :placeholder="m.addPage"
          :class="panel.composerInput()"
        />
        <button v-if="draft.trim()" type="submit" :class="panel.pill()">{{ m.add }}</button>
      </form>
    </div>
    <div :class="styles.foot()">
      <slot name="foot" />
      <button
        v-if="aiAvailable && suggestion.available && ready"
        type="button"
        :class="panel.pill()"
        :disabled="asking"
        :aria-busy="asking || undefined"
        @click="suggestion.suggest"
      >
        <icon-hugeicons-loading-03 v-if="asking" :class="['size-3', motionStyles.spinner]" />
        <icon-hugeicons-sparkles v-else class="size-3" />
        {{ asking ? m.suggestingPages : m.suggestPages }}
      </button>
    </div>
    <p v-if="failure" role="alert" :class="styles.failure()">
      {{ m.suggestPagesFailed({ error: failure }) }}
    </p>
  </div>
</template>
