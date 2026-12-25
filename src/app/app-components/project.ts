import { createEventHook, useLocalStorage } from '@vueuse/core'
import { shallowRef } from 'vue'

import { listenToProjects, native, type AppProject } from './native'

// The app whose components are at hand, one at a time in a window. Its folder is known on this
// computer only: a document remembers the app's name, and the folder is looked up here by it.

export type ProjectProblem = 'no-project' | 'no-framework' | 'not-installed' | 'no-vite' | 'failed'

export type ProjectState =
  | { status: 'none' }
  /** Opening a folder runs what it holds, so the person says yes to it the first time. */
  | { status: 'asking' | 'opening'; folder: string }
  | { status: 'open'; folder: string; project: AppProject }
  | { status: 'failed'; folder: string; problem: ProjectProblem; detail: string }

export const projectState = shallowRef<ProjectState>({ status: 'none' })

/** Folders of apps opened here before, by the name of the app. */
const folders = useLocalStorage<Record<string, string>>('kalka:app-components:folders', {})
const trusted = useLocalStorage<string[]>('kalka:app-components:trusted', [])

const refreshed = createEventHook<string>()
/** Called after files of the open app changed, however they did, with its folder. */
export const onProjectRefreshed = refreshed.on

/** The open project, when there is one. */
export const openedProject = () =>
  projectState.value.status === 'open' ? projectState.value : null

const PROBLEM = /\b(no-project|no-framework|not-installed|no-vite)\b/
const isProblem = (word: string | undefined): word is ProjectProblem => word !== undefined

let listening: Promise<void> | null = null

function listen(): Promise<void> {
  listening ??= listenToProjects({
    changed: (folder) => void readAgain(folder),
    stopped: (folder) => {
      if (openedProject()?.folder === folder) projectState.value = { status: 'none' }
    }
  })
  return listening
}

/** Reads the app's components again after its files changed. */
async function readAgain(folder: string): Promise<void> {
  const { components } = await native.list(folder)
  const open = openedProject()
  if (open?.folder !== folder) return
  projectState.value = { ...open, project: { ...open.project, components } }
  await refreshed.trigger(folder)
}

/** Opens the app in a folder, once the person has agreed to run what it holds. */
export async function openProject(folder: string): Promise<void> {
  const now = projectState.value
  if (now.status === 'open' && now.folder === folder) return
  if (now.status === 'opening' && now.folder === folder) return
  if (!trusted.value.includes(folder)) {
    projectState.value = { status: 'asking', folder }
    return
  }
  if (now.status === 'open') void native.close(now.folder)
  const opening: ProjectState = { status: 'opening', folder }
  projectState.value = opening
  try {
    await listen()
    const project = await native.open(folder)
    if (projectState.value !== opening) return
    folders.value = { ...folders.value, [project.name]: folder }
    projectState.value = { status: 'open', folder, project }
  } catch (error) {
    if (projectState.value !== opening) return
    const detail = error instanceof Error ? error.message : String(error)
    const [, word] = PROBLEM.exec(detail) ?? []
    const problem = isProblem(word) ? word : 'failed'
    projectState.value = { status: 'failed', folder, problem, detail }
  }
}

export async function trustProject(): Promise<void> {
  const { value: state } = projectState
  if (state.status !== 'asking') return
  trusted.value = [...trusted.value, state.folder]
  await openProject(state.folder)
}

export function leaveProject(): void {
  const open = openedProject()
  projectState.value = { status: 'none' }
  if (open) void native.close(open.folder)
}

/** Opens the app a document's components came from, when its folder is known and agreed to. */
export async function reopenProject(name: string): Promise<void> {
  const folder = folders.value[name]
  if (projectState.value.status === 'none' && folder && trusted.value.includes(folder))
    await openProject(folder)
}

/** Asks for the folder of an app and opens it. */
export async function chooseProject(title: string): Promise<void> {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const folder = await open({ title, directory: true })
  if (typeof folder === 'string') await openProject(folder)
}
