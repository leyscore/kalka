import { computed, toRaw } from 'vue'

import {
  hasBrief,
  hasComponentUsage,
  projectMemoryOf,
  type ProjectMemory
} from '@kalka/scene-graph'

import { rootFieldRevision } from '@/app/document/root-revision'
import type { EditorStore } from '@/app/editor/active-store'

/**
 * The project's memory as the app shows it. The memory itself lives on the document's root
 * (`@kalka/scene-graph` project memory), so it is saved with the document, reaches MCP agents, and
 * works in the browser as on the desktop, with or without a Kalka folder.
 */

const revisionOf = rootFieldRevision('projectMemory')

/** The memory of the store's document, read again whenever it changes or the document does. */
export function readProjectMemory(store: EditorStore): ProjectMemory {
  // Opening a document replaces the graph and bumps the scene version.
  void store.state.sceneVersion
  void revisionOf(store.graph).value
  return projectMemoryOf(toRaw(store.graph))
}

/** What the chat's line says Kalka knows: whether there is a brief, and how many pages, rules and decisions. */
export interface ProjectKnowledge {
  brief: boolean
  pages: number
  rules: number
  decisions: number
  references: number
  components: number
}

export function projectKnowledge(memory: ProjectMemory): ProjectKnowledge {
  return {
    brief: hasBrief(memory.brief),
    pages: memory.pages.length,
    rules: memory.rules.length,
    decisions: memory.decisions.length,
    references: memory.references.length,
    components: Object.values(memory.components).filter(hasComponentUsage).length
  }
}

export function useProjectMemory(store: EditorStore) {
  const memory = computed(() => readProjectMemory(store))
  const knowledge = computed(() => projectKnowledge(memory.value))
  return { memory, knowledge }
}
