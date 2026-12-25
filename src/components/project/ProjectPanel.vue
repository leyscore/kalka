<script setup lang="ts">
import { ref, toRaw } from 'vue'

import { useProjectMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { useProject } from '@/app/project/use'
import { aiHidden } from '@/app/settings/preferences/store'
import InstructionsPanel from '@/components/instructions/InstructionsPanel.vue'
import { projectPanel } from '@/theme/panel/project'

import ProjectBrief from './ProjectBrief.vue'
import ProjectDecisions from './ProjectDecisions.vue'
import ProjectPages from './ProjectPages.vue'
import ProjectReferences from './ProjectReferences.vue'
import ProjectRules from './ProjectRules.vue'

/**
 * What Kalka knows about the project, on one page: the brief, the pages, the rules, the decisions taken and
 * the references, then the skills and documents agents can be given. Everything here is read by
 * every agent before it designs.
 */
const m = useProjectMessages()
const store = useEditorStore()
const project = useProject(store)
const styles = projectPanel()
/** The last files dropped on References held one that is not an image Kalka keeps. */
const rejected = ref(false)

function imageBytes(hash: string): Uint8Array | undefined {
  return toRaw(store.graph).images.get(hash)
}

async function addImages(files: File[]): Promise<void> {
  const added = await Promise.all(files.map((file) => project.addImage(file)))
  rejected.value = added.includes(false)
}
</script>

<template>
  <div :class="styles.root()" data-test-id="project-panel">
    <header :class="styles.header()">
      <h3 :class="styles.title()">{{ m.title }}</h3>
      <p :class="styles.intro()">{{ m.intro }}</p>
    </header>
    <ProjectBrief
      :brief="project.memory.value.brief"
      :kind="project.memory.value.kind"
      :ai-available="!aiHidden"
      @set="project.setBrief"
      @kind="project.setKind"
      @agent="project.fillBriefWithAgent"
    />
    <ProjectPages :memory="project.memory.value" :ai-available="!aiHidden" />
    <ProjectRules
      :rules="project.memory.value.rules"
      :removed="project.removal.value?.block === 'rules'"
      @add="project.addRule"
      @edit="project.editRule"
      @remove="project.removeRule"
      @undo="project.undoRemoval"
    />
    <ProjectDecisions
      :decisions="project.decisions.value"
      :removed="project.removal.value?.block === 'decisions'"
      :exists="project.exists"
      @note="project.noteDecision"
      @explain="project.explainDecision"
      @reveal="project.reveal"
      @remove="project.forgetDecision"
      @undo="project.undoRemoval"
    />
    <ProjectReferences
      :references="project.memory.value.references"
      :image-bytes="imageBytes"
      :removed="project.removal.value?.block === 'references'"
      :rejected="rejected"
      @link="(typed, done) => done(project.addLink(typed))"
      @images="addImages"
      @open="project.openReference"
      @remove="project.removeReference"
      @undo="project.undoRemoval"
    />
    <InstructionsPanel v-if="!aiHidden" embedded />
  </div>
</template>
