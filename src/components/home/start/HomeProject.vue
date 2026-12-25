<script setup lang="ts">
import { useI18n, useProjectMessages } from '@kalka/vue'

import { openNewProject } from '@/app/project/plan/new'
import { openFileDialog, openFolderDialog } from '@/app/shell/menu/use'
import { isTauri } from '@/app/tauri/env'
import { homeProject } from '@/theme/home/start'

/**
 * The first choice on Home: begin a project with its brief and its pages, or go on with one. The
 * desktop app opens the project's folder; a browser, which reads no folder, its file.
 */
const m = useProjectMessages()
const { welcome } = useI18n()
const styles = homeProject()
const folders = isTauri()
</script>

<template>
  <div role="group" :aria-label="m.title" :class="styles.root()">
    <button
      type="button"
      :class="styles.choice()"
      data-test-id="home-new-project"
      @click="openNewProject()"
    >
      <icon-hugeicons-folder-plus :class="styles.icon()" aria-hidden="true" />
      <span :class="styles.words()">
        <span :class="styles.name()">{{ m.newProject }}</span>
        <span :class="styles.hint()">{{ welcome.newProjectHint }}</span>
      </span>
    </button>
    <button
      v-if="folders"
      type="button"
      :class="styles.choice()"
      data-test-id="home-open-folder"
      @click="openFolderDialog"
    >
      <icon-hugeicons-folder-open :class="styles.icon()" aria-hidden="true" />
      <span :class="styles.words()">
        <span :class="styles.name()">{{ welcome.existingFolder }}</span>
        <span :class="styles.hint()">{{ welcome.existingFolderHint }}</span>
      </span>
    </button>
    <button
      v-else
      type="button"
      :class="styles.choice()"
      data-test-id="home-open-file"
      @click="openFileDialog"
    >
      <icon-hugeicons-file-import :class="styles.icon()" aria-hidden="true" />
      <span :class="styles.words()">
        <span :class="styles.name()">{{ welcome.existingFile }}</span>
        <span :class="styles.hint()">{{ welcome.existingFileHint }}</span>
      </span>
    </button>
  </div>
</template>
