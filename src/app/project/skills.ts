import { computedAsync } from '@vueuse/core'
import { computed, ref, type Ref } from 'vue'

import { readInstructionCatalog } from '@/app/document/instructions/read'
import { closeSettings } from '@/app/settings/open'
import { settingsLeft } from '@/app/settings/route'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { allTabs, getTabById, switchTab } from '@/app/tabs'
import { isTauri } from '@/app/tauri/env'

export interface ProjectSkills {
  /** The tab the project is open in. */
  id: string
  name: string
  /** What its folder holds, by the names they are asked for with; null when it has no folder. */
  skills: readonly string[] | null
}

/** The Project panel is about to be shown for its skills, which it should bring in sight. */
export const skillsInSight = ref(false)

async function skillsOf(tabId: string): Promise<readonly string[] | null> {
  const path = getTabById(tabId)?.store.getDocumentFilePath()
  if (!path || !isTauri()) return null
  try {
    const { stat } = await import('@tauri-apps/plugin-fs')
    if (!(await stat(path)).isDirectory) return null
    return (await readInstructionCatalog(path)).skills
  } catch {
    // The folder went away since the document was opened.
    return null
  }
}

/** The projects open in the window and their skills, for whoever is not in a project. */
export function useProjectSkills(): {
  projects: Readonly<Ref<readonly ProjectSkills[]>>
  open: (tabId: string) => Promise<void>
} {
  const { show } = useLeftPanel()
  const documents = computed(() => allTabs.value.filter(({ isHome }) => !isHome))
  const skills = computedAsync(
    () =>
      Promise.all(documents.value.map(async ({ id }) => [id, await skillsOf(id)] as const)).then(
        (entries) => new Map(entries)
      ),
    new Map<string, readonly string[] | null>()
  )
  return {
    projects: computed(() =>
      documents.value.map(({ id, name }) => ({ id, name, skills: skills.value.get(id) ?? null }))
    ),
    /** Leaves Settings for the project, on its skills. */
    async open(tabId) {
      closeSettings()
      await settingsLeft()
      if (!switchTab(tabId)) return
      skillsInSight.value = true
      show('instructions')
    }
  }
}
