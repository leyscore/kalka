import { compact, partition } from 'es-toolkit'
import { computed } from 'vue'
import IconFile from '~icons/hugeicons/file-01'
import IconFiles from '~icons/hugeicons/files-01'

import type { SceneNode } from '@kalka/scene-graph'
import {
  isPageDivider,
  usePageMessages,
  type CommandPaletteGroup,
  type CommandPaletteItem
} from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { presenceByPage } from '@/app/presence/registry'
import { activeTab } from '@/app/tabs'

/** How many recent pages the palette lists before anything is typed. */
const RECENT_LISTED = 5

/** Makes a document's pages into palette entries, each with a note and who works on it. */
function pageEntries(store: EditorStore) {
  const presence = presenceByPage(store)
  return ({ id, name }: SceneNode, note?: string): CommandPaletteItem => {
    const people = presence.get(id)?.map((person) => person.name)
    return {
      id: `page:${id}`,
      label: name,
      description: compact([note, people?.join(', ')]).join(' · ') || undefined,
      icon: IconFile,
      onSelect: () => void store.switchPage(id)
    }
  }
}

/** The pages to go to other than the current one: those visited last, latest first, and the rest. */
function otherPages(store: EditorStore, pages: SceneNode[]) {
  const visited = store.recentPages.value.filter((id) => id !== store.state.currentPageId)
  const recent = compact(visited.map((id) => pages.find((page) => page.id === id))).slice(
    0,
    RECENT_LISTED
  )
  const [, rest] = partition(
    pages,
    (page) => page.id === store.state.currentPageId || recent.includes(page)
  )
  return { recent, rest }
}

/**
 * The palette's pages: the recent ones, then "Go to page" for a list of them all. Typing a name
 * finds the others too.
 */
export function usePagePaletteGroup() {
  const messages = usePageMessages()

  return computed<CommandPaletteGroup | null>(() => {
    const tab = activeTab.value
    if (!tab || tab.kind === 'home') return null
    const { store } = tab
    // Pages come, go and change name with the scene.
    void store.state.sceneVersion
    const entry = pageEntries(store)
    const pages = store.graph.getPages().filter((page) => !isPageDivider(page))
    const { recent, rest } = otherPages(store, pages)
    const { pages: label, goToPage, recentPage, currentPage } = messages.value

    const goTo: CommandPaletteItem = {
      id: 'pages:go-to',
      label: goToPage,
      icon: IconFiles,
      children: pages.map((page) =>
        page.id === store.state.currentPageId
          ? { ...entry(page, currentPage), disabled: true }
          : entry(page)
      )
    }
    const found = rest.map((page) => ({ ...entry(page), searchOnly: true }))
    return {
      id: 'pages',
      label,
      items: [...recent.map((page) => entry(page, recentPage)), goTo, ...found]
    }
  })
}
