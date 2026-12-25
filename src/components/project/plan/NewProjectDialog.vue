<script setup lang="ts">
import { RadioGroupItem, RadioGroupRoot } from 'reka-ui'
import { computed } from 'vue'

import { useCommonMessages, useProjectMessages } from '@kalka/vue'

import { folderName } from '@/app/document/io/kalka-folder'
import { aiHidden } from '@/app/settings/preferences/store'
import { useProjectKinds } from '@/components/project/kinds'
import AppButton from '@/components/ui/button/AppButton.vue'
import {
  AppDialogActions,
  AppDialogBody,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import { newProject } from '@/theme/new-project'

import PlanEditor from './PlanEditor.vue'
import { useNewProject } from './useNewProject'

/**
 * Begins a project before anything is drawn: what it is and who it is for, then its pages and
 * their sections. Only a way in: all of it stays in the Project panel, to change at any time.
 */
const m = useProjectMessages()
const common = useCommonMessages()
const kinds = useProjectKinds()
const styles = newProject()
const { open, folder, step, name, kind, brief, pages, ownPages, source, create } = useNewProject()

const hint = computed(() =>
  step.value === 'brief' ? m.value.newProjectBriefHint : m.value.newProjectPagesHint
)
</script>

<template>
  <AppDialogRoot v-model:open="open" size="lg" data-test-id="new-project">
    <AppDialogHeader :heading="m.newProject" :description="hint" :close-label="common.close" />
    <AppDialogBody>
      <form
        v-if="step === 'brief'"
        id="new-project-brief"
        :class="styles.form()"
        @submit.prevent="step = 'pages'"
      >
        <AppAlert
          v-if="folder"
          tone="info"
          :heading="m.folderHasNoProject({ folder: folderName(folder) })"
          :description="m.folderHasNoProjectHint"
        />
        <label :class="styles.field()">
          <span :class="styles.label()">{{ m.projectName }}</span>
          <AppInput v-model="name" size="md" autofocus :placeholder="m.projectNamePlaceholder" />
        </label>
        <div :class="styles.field()">
          <span id="new-project-kind" :class="styles.label()">{{ m.kind }}</span>
          <RadioGroupRoot v-model="kind" aria-labelledby="new-project-kind" :class="styles.kinds()">
            <RadioGroupItem
              v-for="option in kinds"
              :key="option.value"
              :value="option.value"
              :class="styles.kind()"
            >
              <component :is="option.icon" :class="styles.kindIcon()" aria-hidden="true" />
              {{ option.label }}
            </RadioGroupItem>
          </RadioGroupRoot>
        </div>
        <label :class="styles.field()">
          <span :class="styles.label()">{{ m.briefAbout }}</span>
          <AppTextarea v-model="brief.about" :rows="2" :placeholder="m.briefAboutPlaceholder" />
        </label>
        <label :class="styles.field()">
          <span :class="styles.label()">{{ m.briefAudience }}</span>
          <AppInput v-model="brief.audience" size="md" :placeholder="m.briefAudiencePlaceholder" />
        </label>
        <div :class="styles.pair()">
          <label :class="styles.field()">
            <span :class="styles.label()">{{ m.briefProblem }}</span>
            <AppInput v-model="brief.problem" size="md" :placeholder="m.briefProblemPlaceholder" />
          </label>
          <label :class="styles.field()">
            <span :class="styles.label()">{{ m.briefGoal }}</span>
            <AppInput v-model="brief.goal" size="md" :placeholder="m.briefGoalPlaceholder" />
          </label>
        </div>
      </form>
      <PlanEditor
        v-else
        :pages="pages"
        :source="source"
        :ai-available="!aiHidden"
        @change="ownPages = $event"
      />
    </AppDialogBody>
    <AppDialogFooter>
      <template v-if="step === 'brief'">
        <AppDialogActions :action="m.nextPages" type="submit" form="new-project-brief" />
      </template>
      <template v-else>
        <AppButton size="md" variant="ghost" :class="styles.back()" @click="step = 'brief'">
          {{ m.backToBrief }}
        </AppButton>
        <AppDialogActions :action="m.createProject" @confirm="create" />
      </template>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
