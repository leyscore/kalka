import { computed, ref, watchEffect } from 'vue'

import { useEditor } from '#vue/editor/context'
import { useSceneComputed } from '#vue/internal/scene-computed/use'
import { fuzzyFilter } from '#vue/shared/search/fuzzy'
import { collectionCommands, variableCommands } from '#vue/variables/commands'

/**
 * The document's variable collections, the variables of the active one that match a search, and
 * the commands that edit them.
 */
export function useVariables() {
  const editor = useEditor()

  // Copies: the editor changes a collection in place, and a component handed the same object
  // again would miss the mode it gained or the name it was given.
  const collections = useSceneComputed(() =>
    editor.getCollections().map((it) => structuredClone(it))
  )

  const activeCollectionId = ref(collections.value[0]?.id ?? '')
  watchEffect(() => {
    activeCollectionId.value ||= collections.value[0]?.id ?? ''
  })
  const activeCollection = computed(() => editor.getCollection(activeCollectionId.value) ?? null)
  const activeModes = computed(() => activeCollection.value?.modes ?? [])

  const searchTerm = ref('')
  const setSearchTerm = (term: string) => {
    searchTerm.value = term
  }
  const variables = useSceneComputed(() => {
    const id = activeCollectionId.value
    const members = id ? editor.getVariablesForCollection(id) : []
    return fuzzyFilter(members, ['name', 'description'], searchTerm.value)
  })

  return {
    editor,
    collections,
    activeCollectionId,
    activeCollection,
    activeModes,
    variables,
    searchTerm,
    setSearchTerm,
    ...collectionCommands(editor, activeCollectionId),
    ...variableCommands(editor, () => activeCollection.value)
  }
}
