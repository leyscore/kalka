import { toRaw } from 'vue'

import { projectMemoryOf, type SceneGraph } from '@kalka/scene-graph'

import { INSTRUCTIONS_DIR, PROJECT_MEMORY_FILE } from '@/app/document/instructions/layout'
import { isKalkaFolderPath, joinFolderPath } from '@/app/document/io/kalka-folder'
import type { EditorStore } from '@/app/editor/active-store'
import { isTauri } from '@/app/tauri/env'

import { projectMemoryMarkdown } from './markdown'

const HEADER = `<!-- Written by Kalka from the Project panel. Edit it there: changes made here are replaced. -->`

/** Waits this long after the last change before writing, so typing a brief writes once. */
const MIRROR_DELAY = 800

const pending = new WeakMap<EditorStore, ReturnType<typeof setTimeout>>()

/** A component's name by id, when it is still in the document. */
export function componentNameIn(graph: SceneGraph) {
  return (id: string): string | undefined => {
    const node = graph.getNode(id)
    return node && (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET')
      ? node.name
      : undefined
  }
}

/**
 * Keeps `instructions/project.md` of a Kalka folder in step with the memory, so Git and the
 * agents that read the folder's files see the brief, the rules and the journal. The memory itself
 * stays in the document; the file is a copy, rewritten after each change, and not read back.
 */
export function mirrorProjectMemory(store: EditorStore): void {
  const path = store.getDocumentFilePath()
  if (!path || !isTauri() || !isKalkaFolderPath(path)) return
  const waiting = pending.get(store)
  if (waiting) clearTimeout(waiting)
  pending.set(
    store,
    setTimeout(() => {
      pending.delete(store)
      void writeMirror(path, toRaw(store.graph))
    }, MIRROR_DELAY)
  )
}

async function writeMirror(folder: string, graph: SceneGraph): Promise<void> {
  try {
    const { exists, mkdir, remove, writeTextFile } = await import('@tauri-apps/plugin-fs')
    const root = joinFolderPath(folder, INSTRUCTIONS_DIR)
    const file = joinFolderPath(root, PROJECT_MEMORY_FILE)
    const text = projectMemoryMarkdown(projectMemoryOf(graph), {
      componentName: componentNameIn(graph)
    })
    if (!text) {
      if (await exists(file)) await remove(file)
      return
    }
    await mkdir(root, { recursive: true })
    await writeTextFile(file, `${HEADER}\n\n# Project\n\n${text}\n`)
  } catch {
    // The copy is a convenience; the memory is saved with the document either way.
  }
}
