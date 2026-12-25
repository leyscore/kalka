import { useEventListener } from '@vueuse/core'
import { ref, shallowRef } from 'vue'

import { folderFileMarkdown, openFolderFile } from '@/app/document/folder/view'
import { joinFolderPath } from '@/app/document/io/kalka-folder'
import type { EditorStore } from '@/app/editor/active-store'
import { isTauri } from '@/app/tauri/env'

import { DOCUMENTS_DIR, INSTRUCTIONS_DIR, SKILLS_DIR } from './layout'
import { skillSlug } from './library'
import { hasInstructions, listInstructions, type InstructionListing } from './read'
import { startInstructions } from './starter'

const NOTHING: InstructionListing = { standing: [], skills: [], documents: [] }

const ADDED_IN = { skill: SKILLS_DIR, document: DOCUMENTS_DIR }
/** What the person can add to a project by naming it. */
export type AddedInstruction = keyof typeof ADDED_IN

/**
 * `none`: the document has no folder on this computer to keep instructions in. `empty`: it has
 * one, without instructions yet. `ready`: its instructions are listed.
 */
export type InstructionsState = 'none' | 'empty' | 'ready'

/**
 * A document's instructions for the panel that shows them: the rules, skills and documents of
 * the folder it is saved in.
 */
export function useInstructions(store: Pick<EditorStore, 'getDocumentFilePath'>) {
  const folder = ref<string | null>(null)
  const state = ref<InstructionsState>('none')
  const listing = shallowRef<InstructionListing>(NOTHING)
  const error = ref('')
  async function refresh(): Promise<void> {
    const path = store.getDocumentFilePath()
    try {
      const { stat } = await import('@tauri-apps/plugin-fs')
      const isFolder = Boolean(path) && isTauri() && (await stat(path ?? '')).isDirectory
      folder.value = isFolder ? path : null
      if (!folder.value) {
        state.value = 'none'
        listing.value = NOTHING
        return
      }
      if (!(await hasInstructions(folder.value))) {
        state.value = 'empty'
        listing.value = NOTHING
        return
      }
      listing.value = await listInstructions(folder.value)
      state.value = 'ready'
      error.value = ''
    } catch {
      folder.value = null
      state.value = 'none'
      listing.value = NOTHING
    }
  }

  /** Opens a file of the folder's instructions, to read and to write. */
  async function open(relative: string): Promise<void> {
    if (!folder.value) return
    const path = `${INSTRUCTIONS_DIR}/${relative}`
    try {
      const { readFile } = await import('@tauri-apps/plugin-fs')
      const editablePath = joinFolderPath(folder.value, path)
      openFolderFile.value = {
        path,
        name: relative.split('/').pop() ?? relative,
        kind: 'text',
        bytes: await readFile(editablePath),
        editablePath
      }
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  }

  /** Gives the folder the summary and the rules to fill in. */
  async function start(): Promise<void> {
    if (!folder.value) return
    try {
      await startInstructions(folder.value)
      await refresh()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  }

  /** Adds an empty skill or document to the project and opens it ready to write. */
  async function add(kind: AddedInstruction, title: string): Promise<void> {
    const name = skillSlug(title)
    if (!folder.value || !name) return
    const directory = ADDED_IN[kind]
    try {
      const { exists, mkdir, writeTextFile } = await import('@tauri-apps/plugin-fs')
      // The first thing added brings the summary and the rules with it.
      await startInstructions(folder.value)
      const root = joinFolderPath(folder.value, `${INSTRUCTIONS_DIR}/${directory}`)
      await mkdir(root, { recursive: true })
      const file = joinFolderPath(root, `${name}.md`)
      if (!(await exists(file))) await writeTextFile(file, `# ${title.trim()}\n\n`)
      await refresh()
      await open(`${directory}/${name}.md`)
      folderFileMarkdown.value = 'text'
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  }

  useEventListener(window, 'focus', () => void refresh())
  void refresh()

  return {
    state,
    listing,
    error,
    refresh,
    open,
    start,
    add
  }
}
