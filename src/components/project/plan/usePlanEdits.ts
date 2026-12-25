import { useTimeoutFn } from '@vueuse/core'
import { ref, shallowRef } from 'vue'

import {
  isScreenOfPage,
  plannedSection,
  projectPagesFrom,
  type ProjectPage,
  type ProjectSection
} from '@kalka/scene-graph'

import { REMOVAL_UNDO_MS } from '@/app/project/use'

/** What can be taken back, for as long as nothing else changed. */
interface PlanUndo {
  kind: 'removed' | 'replaced'
  pages: readonly ProjectPage[]
}

function moved<T extends ProjectSection>(items: readonly T[], id: string, index: number): T[] {
  const rest = items.filter((item) => item.id !== id)
  const item = items.find((candidate) => candidate.id === id)
  return item ? rest.toSpliced(Math.max(0, index), 0, item) : rest
}

/** Everything that can be done to a list of pages; `change` receives the whole new list. */
export function usePlanEdits(
  pages: () => readonly ProjectPage[],
  change: (pages: ProjectPage[]) => void
) {
  const undoable = shallowRef<PlanUndo | null>(null)
  const { start: keepUndo } = useTimeoutFn(() => (undoable.value = null), REMOVAL_UNDO_MS, {
    immediate: false
  })
  /** The page whose sections are open to edit. */
  const opened = ref<string | null>(null)

  function commit(next: ProjectPage[], kind?: PlanUndo['kind']): void {
    undoable.value = kind ? { kind, pages: pages() } : null
    if (kind) keepUndo()
    change(next)
  }

  function editPage(id: string, edit: (page: ProjectPage) => ProjectPage): void {
    commit(pages().map((page) => (page.id === id ? edit(page) : page)))
  }

  function editSections(
    pageId: string,
    edit: (sections: ProjectSection[]) => ProjectSection[]
  ): void {
    editPage(pageId, (page) => ({ ...page, sections: edit(page.sections) }))
  }

  return {
    undoable,
    opened,
    undo() {
      if (undoable.value) commit([...undoable.value.pages])
    },
    /** Adds a page of that name; one already there is opened instead. */
    addPage(name: string) {
      const known = pages().find((page) => isScreenOfPage(name, page))
      const page = known ?? projectPagesFrom([{ name, sections: [] }]).at(0)
      if (!page) return
      if (!known) commit([...pages(), page])
      opened.value = page.id
    },
    renamePage(id: string, name: string) {
      const known = pages().find((page) => page.id === id)
      if (name.trim() && known?.name !== name) editPage(id, (page) => ({ ...page, name }))
    },
    removePage: (id: string) =>
      commit(
        pages().filter((page) => page.id !== id),
        'removed'
      ),
    movePage: (id: string, index: number) => commit(moved(pages(), id, index)),
    addSection: (pageId: string, name: string) =>
      editSections(pageId, (sections) => [...sections, plannedSection(name)]),
    renameSection: (pageId: string, id: string, name: string) =>
      editSections(pageId, (sections) =>
        sections.map((section) => (section.id === id ? { ...section, name } : section))
      ),
    removeSection: (pageId: string, id: string) =>
      editSections(pageId, (sections) => sections.filter((section) => section.id !== id)),
    moveSection: (pageId: string, id: string, index: number) =>
      editSections(pageId, (sections) => moved(sections, id, index)),
    replace: (next: ProjectPage[]) => commit(next, pages().length > 0 ? 'replaced' : undefined)
  }
}
