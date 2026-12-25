import { computed, toRaw } from 'vue'

import { setProjectPages, type ProjectPage } from '@kalka/scene-graph'
import { useProjectMessages } from '@kalka/vue'

import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import type { EditorStore } from '@/app/editor/active-store'
import { focusNodesOnTheirPage } from '@/app/editor/selection/focus'
import { useLeftPanel } from '@/app/shell/left-panel/use'

import { mirrorProjectMemory } from '../folder'
import { useProjectMemory } from '../memory'
import { drawnPages, drawPagesPrompt, placeEmptyScreen } from './screens'

/** The plan in the Project panel: its pages, which of them are drawn, and how to draw the others. */
export function useProjectPlan(store: EditorStore) {
  const { memory } = useProjectMemory(store)
  const messages = useProjectMessages()
  const { show } = useLeftPanel()

  const pages = computed(() => memory.value.pages)
  const drawn = computed(() => {
    // Screens are drawn, renamed and removed without a change to the memory.
    void store.state.sceneVersion
    return drawnPages(toRaw(store.graph), pages.value)
  })
  const missing = computed(() => pages.value.filter(({ id }) => !drawn.value.has(id)))

  function change(next: readonly ProjectPage[]): void {
    setProjectPages(toRaw(store.graph), next)
    mirrorProjectMemory(store)
  }

  function draw(wanted: readonly ProjectPage[]): void {
    if (wanted.length === 0) return
    const names = wanted.map(({ name }) => name).join(', ')
    queueChatPrompt(store, drawPagesPrompt(wanted, memory.value.kind), {
      displayText: messages.value.drawPages({ pages: names })
    })
    show('ai')
  }

  function place(page: ProjectPage): void {
    placeEmptyScreen(store, page, memory.value.kind)
    store.zoomToSelection()
  }

  async function reveal(page: ProjectPage): Promise<void> {
    const id = drawn.value.get(page.id)
    if (id) await focusNodesOnTheirPage(store, [id])
  }

  return { pages, drawn, missing, change, draw, place, reveal }
}
