<script setup lang="ts">
import { toRaw } from 'vue'

import { useProjectMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { useProject } from '@/app/project/use'
import { aiHidden } from '@/app/settings/preferences/store'
import { toast } from '@/app/shell/ui'
import InstructionsPanel from '@/components/instructions/InstructionsPanel.vue'
import { projectPanel } from '@/theme/panel/project'

import ProjectBrief from './ProjectBrief.vue'
import ProjectDecisions from './ProjectDecisions.vue'
import ProjectReferences from './ProjectReferences.vue'
import ProjectRules from './ProjectRules.vue'

/**
 * What Kalka knows about the project, on one page: the brief, the rules, the decisions taken and
 * the references, then the skills and documents agents can be given. Everything here is read by
 * every agent before it designs.
 */
const m = useProjectMessages()
const store = useEditorStore()
const project = useProject(store)
const styles = projectPanel()

function imageBytes(hash: string): Uint8Array | undefined {
  return toRaw(store.graph).images.get(hash)
}

async function addImages(files: File[]): Promise<void> {
  const added = await Promise.all(files.map((file) => project.addImage(file)))
  if (added.includes(false)) toast.info(m.value.notAnImage)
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
      :ai-available="!aiHidden"
      @set="project.setBrief"
      @agent="project.fillBriefWithAgent"
    />
    <ProjectRules
      :rules="project.memory.value.rules"
      @add="project.addRule"
      @edit="project.editRule"
      @remove="project.removeRule"
    />
    <ProjectDecisions
      :decisions="project.decisions.value"
      @note="project.noteDecision"
      @explain="project.explainDecision"
      @reveal="project.reveal"
      @remove="project.forgetDecision"
    />
    <ProjectReferences
      :references="project.memory.value.references"
      :image-bytes="imageBytes"
      @link="(typed, done) => done(project.addLink(typed))"
      @images="addImages"
      @open="project.openReference"
      @remove="project.removeReference"
    />
    <InstructionsPanel v-if="!aiHidden" embedded />
  </div>
</template>
