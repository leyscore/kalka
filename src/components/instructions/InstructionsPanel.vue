<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue'

import { useI18n, useProjectMessages } from '@kalka/vue'

import { openFolderFile } from '@/app/document/folder/view'
import { INSTRUCTIONS_DIR } from '@/app/document/instructions/layout'
import { useInstructions, type AddedInstruction } from '@/app/document/instructions/use'
import { useEditorStore } from '@/app/editor/active-store'
import { skillsInSight } from '@/app/project/skills'
import { openSettings } from '@/app/settings/open'
import FolderEntryIcon from '@/components/folder/FolderEntryIcon.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { useGlide } from '@/components/ui/motion/useGlide'
import { glidePills } from '@/theme/motion/glide'
import { instructionsPanel } from '@/theme/panel/instructions'

import InstructionName from './InstructionName.vue'

/**
 * `embedded`: shown inside the Project panel, under the brief, rules, decisions and references,
 * which scroll it with them; the folder's own instruction files are listed only when the
 * document is a folder. The person's skills and Kalka's are in Settings: here are the project's.
 */
const { embedded = false } = defineProps<{ embedded?: boolean }>()
const { panels, settings } = useI18n()
const projectMessages = useProjectMessages()
const store = useEditorStore()
const { state, listing, error, open, start, add } = useInstructions(store)
const styles = instructionsPanel()

// The open row's pill slides to the row chosen.
const list = useTemplateRef<HTMLElement>('list')
useGlide(list, {
  active: '[data-slot="row"][data-active]',
  pillClass: glidePills.selected
})

// Asked for from the settings, the skills are brought up from under the brief and the rules.
const skills = useTemplateRef<HTMLElement>('skills')
watch(
  [skillsInSight, skills],
  ([wanted, section]) => {
    if (!wanted || !section) return
    skillsInSight.value = false
    section.scrollIntoView({ block: 'start' })
  },
  { flush: 'post', immediate: true }
)

/** What is being added, while its name is asked for. */
const adding = ref<AddedInstruction | null>(null)

async function create(name: string): Promise<void> {
  if (adding.value) await add(adding.value, name)
  adding.value = null
}

function toggleAdding(kind: AddedInstruction): void {
  adding.value = adding.value === kind ? null : kind
}

function isOpen(path: string): boolean {
  return openFolderFile.value?.path === path
}

function withoutExtension(file: string): string {
  return file.replace(/\.(md|txt)$/i, '')
}
</script>

<template>
  <div
    ref="list"
    :class="styles.root()"
    :data-embedded="embedded || undefined"
    data-test-id="instructions-panel"
  >
    <h3 v-if="!embedded" :class="styles.title()">{{ panels.instructions }}</h3>

    <section ref="skills" :class="styles.group()" data-test-id="instructions-skills">
      <h4 :class="styles.heading()">
        {{ panels.instructionsSkills }}
        <span v-if="listing.skills.length" :class="styles.count()">{{
          listing.skills.length
        }}</span>
        <IconButton
          v-if="state !== 'none'"
          :label="settings.newSkill"
          :class="styles.add()"
          @click="toggleAdding('skill')"
        >
          <icon-hugeicons-plus class="size-3" />
        </IconButton>
      </h4>
      <p :class="styles.hint()">
        {{ state === 'none' ? settings.projectSkillsNeedFolder : panels.instructionsSkillsHint }}
      </p>
      <InstructionName
        v-if="adding === 'skill'"
        :label="settings.newSkill"
        example="pricing-page"
        @name="create"
      />
      <div
        v-for="file in listing.skills"
        :key="`project-${file}`"
        data-slot="row"
        :data-active="isOpen(`${INSTRUCTIONS_DIR}/skills/${file}`) || undefined"
        :class="styles.row()"
      >
        <button type="button" :class="styles.open()" @click="open(`skills/${file}`)">
          <FolderEntryIcon type="skill" />
          <span :class="[styles.name(), styles.command()]">/{{ withoutExtension(file) }}</span>
        </button>
      </div>

      <button
        type="button"
        :class="styles.manage()"
        data-test-id="instructions-manage-skills"
        @click="openSettings('skills')"
      >
        {{ settings.manageSkills }}
      </button>
    </section>

    <section
      v-if="!embedded || state !== 'none'"
      :class="styles.group()"
      data-test-id="instructions-rules"
    >
      <h4 :class="styles.heading()">
        {{ embedded ? projectMessages.folderFiles : panels.instructionsRules }}
        <span v-if="listing.standing.length" :class="styles.count()">
          {{ listing.standing.length }}
        </span>
      </h4>
      <div
        v-for="file in listing.standing"
        :key="file"
        data-slot="row"
        :data-active="isOpen(`${INSTRUCTIONS_DIR}/${file}`) || undefined"
        :class="styles.row()"
      >
        <button type="button" :class="styles.open()" @click="open(file)">
          <FolderEntryIcon type="instruction" />
          <span :class="styles.name()">{{ file }}</span>
        </button>
      </div>
      <template v-if="state !== 'ready'">
        <p :class="styles.hint()">
          {{ state === 'empty' ? panels.instructionsRulesEmpty : panels.instructionsRulesNone }}
        </p>
        <div v-if="state === 'empty'" class="px-2">
          <AppButton size="sm" variant="outline" data-test-id="instructions-start" @click="start">
            {{ panels.folderInstructionsCreate }}
          </AppButton>
        </div>
      </template>
    </section>

    <section :class="styles.group()" data-test-id="instructions-documents">
      <h4 :class="styles.heading()">
        {{ panels.instructionsDocuments }}
        <span v-if="listing.documents.length" :class="styles.count()">
          {{ listing.documents.length }}
        </span>
        <IconButton
          v-if="state === 'ready'"
          :label="panels.instructionsAddDocument"
          :class="styles.add()"
          @click="toggleAdding('document')"
        >
          <icon-hugeicons-plus class="size-3" />
        </IconButton>
      </h4>
      <InstructionName
        v-if="adding === 'document'"
        :label="panels.instructionsAddDocument"
        example="brief"
        @name="create"
      />
      <div
        v-for="file in listing.documents"
        :key="file"
        data-slot="row"
        :data-active="isOpen(`${INSTRUCTIONS_DIR}/documents/${file}`) || undefined"
        :class="styles.row()"
      >
        <button type="button" :class="styles.open()" @click="open(`documents/${file}`)">
          <FolderEntryIcon type="text" />
          <span :class="styles.name()">@{{ file }}</span>
        </button>
      </div>
      <p v-if="listing.documents.length === 0" :class="styles.hint()">
        {{ panels.instructionsDocumentsEmpty }}
      </p>
    </section>

    <AppAlert v-if="error" tone="error" :heading="error" class="mx-4" />
  </div>
</template>
