import { computed, shallowRef, toRaw } from 'vue'

import {
  hasBrief,
  hasComponentUsage,
  projectMemoryOf,
  type ProjectMemory,
  type SceneGraph
} from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

/**
 * The project's memory as the app shows it. The memory itself lives on the document's root
 * (`@kalka/scene-graph` project memory), so it is saved with the document, reaches MCP agents, and
 * works in the browser as on the desktop, with or without a Kalka folder.
 */

/**
 * Counts changes to a graph's memory, wherever they come from: the Project panel, the versions
 * kept, an agent's tool, a document read from disk. Writes leave the design alone, so nothing else
 * redraws.
 */
const revisions = new WeakMap<SceneGraph, ReturnType<typeof shallowRef<number>>>()

function revisionOf(reached: SceneGraph) {
  const graph = toRaw(reached)
  let revision = revisions.get(graph)
  if (!revision) {
    const counter = shallowRef(0)
    revision = counter
    revisions.set(graph, counter)
    graph.onNodeEvents({
      updated: (id, changes) => {
        if (id === graph.rootId && 'projectMemory' in changes) counter.value++
      }
    })
  }
  return revision
}

/** The memory of the store's document, read again whenever it changes or the document does. */
export function readProjectMemory(store: EditorStore): ProjectMemory {
  // Opening a document replaces the graph and bumps the scene version.
  void store.state.sceneVersion
  void revisionOf(store.graph).value
  return projectMemoryOf(toRaw(store.graph))
}

/** What the chat's line says Kalka knows: whether there is a brief, and how many rules and decisions. */
export interface ProjectKnowledge {
  brief: boolean
  rules: number
  decisions: number
  references: number
  components: number
}

export function projectKnowledge(memory: ProjectMemory): ProjectKnowledge {
  return {
    brief: hasBrief(memory.brief),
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
