import { computed, ref } from 'vue'

import type { FontFamilyOption } from '@kalka/core/text'
import { useEditorEvent } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { listFamilies } from '@/app/editor/fonts'

/** The families saved in the open document, and the list that puts them among the host's. */
export function useDocumentFamilies() {
  const store = useEditorStore()
  /** Goes up when the document's fonts change, for a list on screen to read them again. */
  const revision = ref(0)
  const readAgain = () => {
    revision.value += 1
  }
  useEditorEvent('fonts:changed', readAgain)
  useEditorEvent('graph:replaced', readAgain)

  const families = computed(() => {
    void revision.value
    return [...store.graph.fonts.keys()]
  })

  /** A family the document holds is listed as the document's, whoever else has it. */
  async function list(): Promise<FontFamilyOption[]> {
    const byName = new Map((await listFamilies()).map((option) => [option.family, option]))
    for (const family of families.value) byName.set(family, { family, source: 'project' })
    return [...byName.values()].sort((a, b) => a.family.localeCompare(b.family))
  }

  return { families, list, revision }
}
