<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'

import { useI18n, useProjectMessages } from '@kalka/vue'

import { openFolderFile } from '@/app/document/folder/view'
import { INSTRUCTIONS_DIR } from '@/app/document/instructions/layout'
import { useInstructions } from '@/app/document/instructions/use'
import { useEditorStore } from '@/app/editor/active-store'
import { openSettings } from '@/app/settings/open'
import FolderEntryIcon from '@/components/folder/FolderEntryIcon.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { useGlide } from '@/components/ui/motion/useGlide'
import { glidePills } from '@/theme/motion/glide'
import { instructionsPanel } from '@/theme/panel/instructions'

/**
 * `embedded`: shown inside the Project panel, under the brief, rules, decisions and references,
 * which scroll it with them; the folder's own instruction files are listed only when the
 * document is a folder. The person's skills and Kalka's are in Settings: here are the project's.
 */
const { embedded = false } = defineProps<{ embedded?: boolean }>()
const { panels, common, settings } = useI18n()
const projectMessages = useProjectMessages()
const store = useEditorStore()
const { state, listing, error, open, start, addDocument } = useInstructions(store)
const styles = instructionsPanel()

// The open row's pill slides to the row chosen; a soft one follows the pointer.
const list = useTemplateRef<HTMLElement>('list')
useGlide(list, {
  items: '[data-slot="row"]',
  active: '[data-slot="row"][data-active]',
  pillClass: glidePills.selected
})
useGlide(list, { items: '[data-slot="row"]', hover: true, pillClass: glidePills.selectedHover })

/** A document is being added, and the name typed for it. */
const adding = ref(false)
const newName = ref('')

async function create(): Promise<void> {
  if (!newName.value.trim()) return
  await addDocument(newName.value)
  adding.value = false
  newName.value = ''
}

function toggleAdding(): void {
  adding.value = !adding.value
  newName.value = ''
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

    <section :class="styles.group()" data-test-id="instructions-skills">
      <h4 :class="styles.heading()">
        {{ panels.instructionsSkills }}
        <span v-if="listing.skills.length" :class="styles.count()">{{
          listing.skills.length
        }}</span>
      </h4>
      <p :class="styles.hint()">{{ panels.instructionsSkillsHint }}</p>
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
          @click="toggleAdding"
        >
          <icon-hugeicons-plus class="size-3" />
        </IconButton>
      </h4>
      <form v-if="adding" :class="styles.form()" @submit.prevent="create">
        <AppInput
          v-model="newName"
          tone="panel"
          autofocus
          :aria-label="panels.instructionsAddDocument"
          placeholder="brief"
        />
        <AppButton type="submit" size="xs" variant="outline">{{ common.ok }}</AppButton>
      </form>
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
