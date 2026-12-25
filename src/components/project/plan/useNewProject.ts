import { computed, ref, watch } from 'vue'

import {
  emptyProjectMemory,
  projectPagesFrom,
  type ProjectKind,
  type ProjectPage
} from '@kalka/scene-graph'
import { useProjectMessages } from '@kalka/vue'

import { folderName } from '@/app/document/io/kalka-folder'
import { newProjectDialog, startProject } from '@/app/project/plan/new'
import type { PlanSource } from '@/app/project/plan/suggest'
import { startingPages } from '@/app/project/plan/templates'

/**
 * What the New project dialog holds: the brief, then the pages, which begin as the usual ones of
 * the chosen kind and follow it until someone changes them. Closing keeps what was typed;
 * creating the project empties it.
 */
export function useNewProject() {
  const m = useProjectMessages()
  const { open, folder } = newProjectDialog
  const step = ref<'brief' | 'pages'>('brief')
  const name = ref('')
  const kind = ref<ProjectKind>('website')
  const brief = ref(emptyProjectMemory().brief)
  /** The pages once changed by hand or suggested; the usual ones of the kind before that. */
  const ownPages = ref<ProjectPage[] | null>(null)
  const usualPages = computed(() => projectPagesFrom(startingPages(kind.value, m.value)))
  const pages = computed(() => ownPages.value ?? usualPages.value)
  const source = computed<PlanSource>(() => ({
    name: name.value,
    kind: kind.value,
    brief: brief.value
  }))

  watch(folder, (path) => {
    if (path && !name.value.trim()) name.value = folderName(path)
  })

  function reset(): void {
    step.value = 'brief'
    name.value = ''
    kind.value = 'website'
    brief.value = emptyProjectMemory().brief
    ownPages.value = null
    folder.value = null
  }

  function create(): void {
    startProject({ ...source.value, kind: kind.value, pages: pages.value })
    open.value = false
    reset()
  }

  return { open, folder, step, name, kind, brief, pages, ownPages, source, create }
}
