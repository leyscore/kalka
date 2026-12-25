<script setup lang="ts">
import { computed, nextTick } from 'vue'

import { useAppComponentsMessages, useCommonMessages } from '@kalka/vue'

import {
  chooseProject,
  leaveProject,
  openProject,
  placeComponent,
  projectState,
  sampleProps,
  trustProject,
  type AppComponent,
  type ProjectProblem
} from '@/app/app-components'
import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import AppTile from '@/components/assets-panel/app-shelf/AppTile.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppConfirmationDialog } from '@/components/ui/dialog'
import { appShelf } from '@/theme/app-components/shelf'
import { motionStyles } from '@/theme/motion/styles'

/** The components of the person's own React or Vue app, drawn as the app draws them. */
const { query } = defineProps<{ query: string }>()

const editor = useEditorStore()
const words = useAppComponentsMessages()
const common = useCommonMessages()
const classes = appShelf()

const folderName = computed(() => {
  const state = projectState.value
  return state.status === 'none' ? '' : (state.folder.split(/[\\/]/).findLast(Boolean) ?? '')
})
const isAsking = computed(() => projectState.value.status === 'asking')

/** The dialog closes on a yes too, told of right after. */
async function closeQuestion() {
  await nextTick()
  if (isAsking.value) leaveProject()
}

const project = computed(() =>
  projectState.value.status === 'open' ? projectState.value.project : null
)
const shown = computed(() => {
  const wanted = query.trim().toLowerCase()
  return (project.value?.components ?? []).filter(({ name }) => name.toLowerCase().includes(wanted))
})

const PROBLEMS: Record<ProjectProblem, keyof typeof words.value> = {
  'no-project': 'noProject',
  'no-framework': 'noFramework',
  'not-installed': 'notInstalled',
  'no-vite': 'noVite',
  failed: 'failed'
}
const problem = computed(() => {
  const state = projectState.value
  if (state.status !== 'failed') return null
  const detail = state.problem === 'failed' ? state.detail.split('\n')[0] : ''
  return { sentence: String(words.value[PROBLEMS[state.problem]]), detail, folder: state.folder }
})

async function place(component: AppComponent) {
  try {
    await placeComponent(editor, component, sampleProps(component))
  } catch (error) {
    console.warn('[App components]', error)
    toast.error(words.value.placeFailed({ name: component.name }))
  }
}
</script>

<template>
  <section data-test-id="app-shelf" :class="classes.root()">
    <template v-if="project">
      <header :class="classes.header()">
        <h2 :class="classes.name()">{{ project.name }}</h2>
        <IconButton
          :label="words.leave({ name: project.name })"
          data-test-id="app-shelf-leave"
          @click="leaveProject"
        >
          <icon-hugeicons-cancel-01 class="size-3.5" />
        </IconButton>
      </header>
      <div v-if="shown.length > 0" :class="classes.grid()">
        <AppTile
          v-for="component in shown"
          :key="component.id"
          :component
          @place="place(component)"
        />
      </div>
      <p v-else-if="project.components.length === 0" :class="classes.hint({ class: 'px-1' })">
        {{ words.noComponents }}
      </p>
    </template>

    <template v-else-if="projectState.status === 'opening'">
      <header :class="classes.header()" role="status">
        <span :class="classes.name({ class: 'text-muted' })">
          {{ words.opening({ name: folderName }) }}
        </span>
      </header>
      <div :class="[classes.grid(), motionStyles.pulse]" aria-hidden="true">
        <div v-for="tile in 4" :key="tile" :class="classes.waiting()" />
      </div>
    </template>

    <div v-else :class="classes.invite()">
      <!-- A button of an app, held by the canvas, above the file it is written in. -->
      <div :class="classes.sample()" aria-hidden="true">
        <span :class="classes.selected()">
          <span :class="classes.button()"><span :class="classes.buttonWord()" /></span>
          <i v-for="corner in 4" :key="corner" :class="classes.handle()" />
        </span>
        <span :class="classes.sampleFile()">button.tsx</span>
      </div>
      <h2 :class="classes.title()">{{ problem ? problem.sentence : words.invite }}</h2>
      <p v-if="!problem" :class="classes.hint()">{{ words.inviteHint }}</p>
      <p v-else-if="problem.detail" :class="classes.hint({ class: 'break-words' })">
        {{ problem.detail }}
      </p>
      <div :class="classes.actions()">
        <AppButton
          v-if="problem"
          variant="solid"
          color="primary"
          size="sm"
          @click="openProject(problem.folder)"
        >
          {{ words.tryAgain }}
        </AppButton>
        <AppButton
          :variant="problem ? 'ghost' : 'solid'"
          :color="problem ? 'neutral' : 'primary'"
          size="sm"
          data-test-id="app-shelf-open"
          @click="chooseProject(words.open)"
        >
          {{ problem ? words.openAnother : words.open }}
        </AppButton>
      </div>
    </div>

    <AppConfirmationDialog
      :open="isAsking"
      :heading="words.trust({ name: folderName })"
      :description="words.trustHint"
      :confirm-label="words.trustConfirm"
      :cancel-label="common.cancel"
      @update:open="closeQuestion"
      @confirm="trustProject"
    />
  </section>
</template>
