import * as v from 'valibot'

import { parseToolArgs } from '@kalka/core/tools'

import { resolveAutomationTarget, type AutomationTarget } from '@/app/automation/bridge/target'
import { resolveBrowserFileURL } from '@/app/document/io/web/body'
import { openBrowserFileFromURL } from '@/app/shell/menu/files'
import { openFileFromPath } from '@/app/shell/menu/use'
import { closeTab, createTab, getActiveStore, getTabById } from '@/app/tabs'
import { isTauri } from '@/app/tauri/env'

const destination = v.object({ path: v.optional(v.string()) })
const closing = v.object({
  ...destination.entries,
  /** What becomes of changes that are not in the file yet. */
  unsaved: v.optional(v.picklist(['error', 'save', 'discard']), 'error')
})

/** Makes the folders a file will be in; only the desktop app writes to a path. */
export async function ensureTauriParentDirectory(path: string): Promise<void> {
  if (!isTauri()) return
  const paths = import('@tauri-apps/api/path')
  const { mkdir } = await import('@tauri-apps/plugin-fs')
  const folder = await (await paths).dirname(path)
  if (folder !== path) await mkdir(folder, { recursive: true })
}

/**
 * Refuses a path the app would not save as a design. `open_file` reads other extensions, such as
 * `.pen`, as other formats, so this comes before a byte is written, and names the path to use.
 */
function requireDesignPath(path: string): void {
  if (/\.(fig|kalka)$/i.test(path)) return
  const instead = path.replace(/(\.[^./\\]*)?$/, '.fig')
  const rule = 'only .fig and .kalka files can be saved'
  throw new Error(`Cannot save to "${path}": ${rule}. Save to "${instead}" instead.`)
}

/** Saves to `path`, or to the document's own file; never through a dialog nobody may answer. */
async function save(store: AutomationTarget['store'], path?: string): Promise<void> {
  const { documentName: name } = store.state
  if (path) {
    requireDesignPath(path)
    await ensureTauriParentDirectory(path)
  } else if (!store.hasWritableSource()) {
    throw new Error(`"${name}" has not been saved to a file yet; pass a path to save it`)
  }
  // When a save to a new path fails, the document stays with the file it had.
  const saved = await (path ? store.saveFigFileToPath(path) : store.saveFigFile())
  if (!saved) throw new Error(`Could not save "${name}"`)
}

export async function saveDocument({ store }: AutomationTarget, args: unknown) {
  await save(store, parseToolArgs('save_file', destination, args).path)
  return { saved: true }
}

export async function closeDocument({ store, documentId }: AutomationTarget, args: unknown) {
  const { path, unsaved } = parseToolArgs('close_file', closing, args)
  if (unsaved !== 'discard' && store.hasUnsavedChanges()) {
    if (unsaved === 'error') {
      const choices = 'CLI --save or --discard, MCP unsaved "save" or "discard"'
      const problem = `"${store.state.documentName}" has unsaved changes`
      throw new Error(`${problem}. Save or discard them: ${choices}`)
    }
    await save(store, path)
  }
  await closeTab(documentId, unsaved === 'discard' ? 'discard' : 'save')
  return { closed: !getTabById(documentId) }
}

/** Opens an empty document, saved at once when `args` has a path. */
export async function newDocument(args: unknown) {
  const { path } = parseToolArgs('new_document', destination, args)
  const { id, store } = createTab()
  if (path) {
    await save(store, path).catch(async (error: unknown) => {
      await closeTab(id, 'discard')
      throw error
    })
  }
  const target = resolveAutomationTarget(store, { document_id: id })
  return { target, result: { created: true } }
}

/**
 * Opens a file and brings it to the front. In a browser the path is an address, fetched with the
 * limits and checks of any link: a client is not trusted more than one.
 */
export async function openDocument(args: unknown) {
  const { path } = args as { path?: string }
  if (!path) throw new Error('Missing "path" in args')
  await (isTauri() ? openFileFromPath(path) : openBrowserFileFromURL(resolveBrowserFileURL(path)))
  return { target: resolveAutomationTarget(getActiveStore()), result: { opened: true } }
}
