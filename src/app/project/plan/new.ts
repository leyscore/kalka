import { ref, shallowRef, toRaw } from 'vue'

import {
  setProjectBrief,
  setProjectKind,
  setProjectPages,
  type ProjectBrief,
  type ProjectKind,
  type ProjectPage
} from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { createDocumentInCurrentTab } from '@/app/tabs'

/** The New project dialog, opened from Home or by a folder that holds no Kalka project yet. */
export const newProjectDialog = {
  open: ref(false),
  /** The folder it was opened for, whose name the project takes; null from Home. */
  folder: shallowRef<string | null>(null)
}

export function openNewProject(folder: string | null = null): void {
  newProjectDialog.folder.value = folder
  newProjectDialog.open.value = true
}

export interface NewProject {
  name: string
  kind: ProjectKind
  brief: ProjectBrief
  pages: readonly ProjectPage[]
}

/** A new document that knows its brief and its pages, with the Project panel open on them. */
export function startProject({ name, kind, brief, pages }: NewProject): EditorStore {
  const { store } = createDocumentInCurrentTab()
  const graph = toRaw(store.graph)
  setProjectKind(graph, kind)
  setProjectBrief(graph, brief)
  setProjectPages(graph, pages)
  if (name.trim()) store.state.documentName = name.trim()
  useLeftPanel().show('instructions')
  return store
}
