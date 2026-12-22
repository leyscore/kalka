import { afterEach, describe, expect, test } from 'bun:test'

import { writeKalkaFolder } from '@kalka/core/io/formats/kalka'
import { SceneGraph } from '@kalka/scene-graph'

import { kalkaFolderChangedOutside, writeKalkaFolderFiles } from '@/app/document/io/kalka-folder'
import { createEditorStore } from '@/app/editor/session'
import { toast } from '@/app/shell/ui'

import { memoryFileSystem, type MemoryWatch } from '#tests/helpers/tauri/memory-fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

const FOLDER = '/work/doc'
const MODIFIED = { type: { modify: { kind: 'any' } } }
/** Autosave waits three seconds after the last edit. */
const AUTOSAVED_MS = 3300

type Store = ReturnType<typeof createEditorStore>
const stores: Store[] = []
afterEach(async () => {
  for (const store of stores.splice(0)) store.dispose()
  for (const entry of toast.toasts.value) toast.remove(entry.id)
  await clearTauriMocks()
})

async function until(condition: () => boolean): Promise<void> {
  for (let tries = 0; tries < 400 && !condition(); tries++) await Bun.sleep(5)
  expect(condition()).toBe(true)
}

function layerNames(store: Store): string[] {
  return [...store.graph.getAllNodes()].map(({ name }) => name)
}

/** The document open here, saved in its folder and watched there. */
async function openDocument() {
  const watches: MemoryWatch[] = []
  const files = await memoryFileSystem({}, watches)
  const store = createEditorStore()
  stores.push(store)
  store.state.autosaveEnabled = true
  expect(await store.saveKalkaFolderToPath(FOLDER)).toBe(true)
  await until(() => watches.length === 1)
  return { files, store, watch: watches[0] }
}

/** Puts another branch's document in the folder, as git does: behind the app's back. */
async function switchBranch(files: Map<string, Uint8Array>): Promise<void> {
  const graph = new SceneGraph()
  graph.createNode('FRAME', graph.getPages()[0].id, { name: 'From git', width: 320, height: 200 })
  for (const { path, content } of await writeKalkaFolder(graph))
    files.set(`${FOLDER}/${path}`, content)
}

function savedText(files: Map<string, Uint8Array>): string {
  return [...files]
    .filter(([path]) => path.startsWith(`${FOLDER}/pages/`))
    .map(([, content]) => new TextDecoder().decode(content))
    .join('\n')
}

describe('a Kalka folder another app changes while its document is open', () => {
  test('is watched whole, and read again when nothing here is unsaved', async () => {
    const { files, store, watch } = await openDocument()
    expect(watch).toMatchObject({ paths: [FOLDER], options: { recursive: true } })
    await switchBranch(files)
    watch.onEvent.onmessage(MODIFIED)
    await until(() => layerNames(store).includes('From git'))
    expect(store.hasUnsavedChanges()).toBe(false)
  })

  test('is not read again after a save of ours, or a change to its instructions', async () => {
    const { files, store, watch } = await openDocument()
    store.createShape('FRAME', 0, 0, 100, 100)
    expect(await store.saveFigFile()).toBe(true)
    const { graph } = store
    files.set(`${FOLDER}/instructions/design.md`, new TextEncoder().encode('# Mine'))
    files.set(`${FOLDER}/README.md`, new TextEncoder().encode('# Mine'))
    watch.onEvent.onmessage(MODIFIED)
    await Bun.sleep(50)
    expect(store.graph).toBe(graph)
    expect(await kalkaFolderChangedOutside(FOLDER)).toBe(false)
  })

  for (const told of [true, false]) {
    const when = told ? 'the watch told of it' : 'no watch tells of it'
    test(`is not replaced by an autosave of edits made here, when ${when}`, async () => {
      const { files, store, watch } = await openDocument()
      store.createShape('FRAME', 0, 0, 100, 100)
      await switchBranch(files)
      if (told) watch.onEvent.onmessage(MODIFIED)
      await Bun.sleep(AUTOSAVED_MS)

      expect(savedText(files)).toContain('From git')
      expect(store.hasUnsavedChanges()).toBe(true)
      expect(toast.toasts.value).toHaveLength(1)
      // Saving is the person's own choice of their version.
      expect(await store.saveFigFile()).toBe(true)
      expect(savedText(files)).not.toContain('From git')
    })
  }

  test('counts as unchanged again once saved or read here', async () => {
    const { files } = await openDocument()
    await writeKalkaFolderFiles(FOLDER, await writeKalkaFolder(new SceneGraph()))
    expect(await kalkaFolderChangedOutside(FOLDER)).toBe(false)
    await switchBranch(files)
    expect(await kalkaFolderChangedOutside(FOLDER)).toBe(true)
  })
})
