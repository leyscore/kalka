import { computed } from 'vue'

import { readIcon, type SceneNode, type VariableCollection } from '@kalka/scene-graph'
import { useSceneComputed } from '@kalka/vue'

import { useEditorStore, type EditorStore } from '@/app/editor/active-store'
import { themeCollections } from '@/app/editor/themes'

/** The value that gives a frame back the theme around it. */
export const AUTO_THEME = '__auto__'

/** Layers a theme can be set on: the ones that hold others. */
const THEMED_TYPES = new Set(['FRAME', 'SECTION', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'])

export interface ThemeRow {
  collection: VariableCollection
  value: string
  options: { value: string; label: string }[]
}

/** The single selected layer whose own theme the Theme section sets, if it can take one. */
export function selectedThemeFrame(store: EditorStore): SceneNode | null {
  const ids = [...store.state.selectedIds]
  const node = ids.length === 1 ? store.graph.getNode(ids[0]) : undefined
  return node && THEMED_TYPES.has(node.type) && !readIcon(node) ? node : null
}

/**
 * The themes of the file and their switches: with nothing selected each switch shows a theme on
 * the whole file, with one frame selected it sets the frame's own theme, Auto giving it back the
 * file's. A theme is a mode of a collection of color variables.
 */
export function useThemes(autoLabel: () => string) {
  const store = useEditorStore()

  const collections = useSceneComputed(() =>
    themeCollections(store).map((collection) => structuredClone(collection))
  )

  /** The frame whose own theme the switches set, or null for the whole file. */
  const frame = useSceneComputed<SceneNode | null>(() => {
    const node = selectedThemeFrame(store)
    return node ? structuredClone(node) : null
  })
  const fileScope = useSceneComputed(() => store.state.selectedIds.size === 0)
  /** The switches show when they have something to set. */
  const available = computed(() => fileScope.value || frame.value !== null)

  const rows = useSceneComputed<ThemeRow[]>(() =>
    collections.value
      .filter((collection) => collection.modes.length > 1)
      .map((collection) => {
        const modes = collection.modes.map((mode) => ({ value: mode.modeId, label: mode.name }))
        const node = frame.value
        if (!node)
          return { collection, value: store.graph.getActiveModeId(collection.id), options: modes }
        return {
          collection,
          value: node.variableModes[collection.id] ?? AUTO_THEME,
          options: [{ value: AUTO_THEME, label: autoLabel() }, ...modes]
        }
      })
  )

  function setTheme(collectionId: string, value: string) {
    const node = frame.value
    if (!node) {
      store.setActiveMode(collectionId, value)
      return
    }
    store.setNodeVariableMode([node.id], collectionId, value === AUTO_THEME ? undefined : value)
  }

  return { collections, rows, frame, fileScope, available, setTheme }
}
