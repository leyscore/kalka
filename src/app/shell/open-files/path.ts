import { zipSync } from 'fflate'

import { isClaudeDesignProject } from '@kalka/core/io/formats/claude-design'
import { KALKA_PROJECT_FILE } from '@kalka/core/io/formats/kalka'

import {
  finishInterruptedFolderSave,
  folderName,
  joinFolderPath,
  listFolderFiles,
  readKalkaFolderAsFile,
  STAGING_FOLDER
} from '@/app/document/io/kalka-folder'
import { offerDocumentPreview } from '@/app/document/preview'
import { rememberRecentFile } from '@/app/recent-files'
import { appPreferences } from '@/app/settings/preferences/store'
import { getTabsSnapshot, openFileInNewTab, switchTab } from '@/app/tabs'
import { findTabByFileIdentity } from '@/app/tabs/open/identity'
import { isTauri } from '@/app/tauri/env'

import { assertReadable } from './formats'

/** The last part of a path, as macOS, Linux or Windows writes it. */
export function pathName(path: string): string {
  return path.split(/[/\\]/).pop() ?? path
}

export async function readTauriDesignFile(path: string): Promise<File> {
  assertReadable(path)
  const { readFile } = await import('@tauri-apps/plugin-fs')
  return new File([await readFile(path)], path.split('/').pop() ?? 'file.fig')
}

/** Opens a document from the disk in a new tab, which saves back to it: a file or a folder. */
export async function openFileFromPath(path: string): Promise<void> {
  if (!isTauri()) return
  const { stat } = await import('@tauri-apps/plugin-fs')
  const { isDirectory, size, mtime } = await stat(path)
  if (isDirectory) return openFolderFromPath(path)
  // What the document showed last time stands on screen while the file is read and decoded.
  if (appPreferences.value.rendering.instantPreviews) {
    offerDocumentPreview({ path, size, modifiedAt: mtime?.getTime() ?? 0 })
  }
  await openFileInNewTab(await readTauriDesignFile(path), undefined, path)
  rememberRecentFile(path)
}

/**
 * A folder exported from Claude Design, as one archive, or null for any other folder. A Kalka
 * folder has its own `project.json`; the export's index is `canvas.json`.
 */
async function packClaudeDesignFolder(path: string): Promise<File | null> {
  const names = await listFolderFiles(path)
  if (names.includes('project.json') || !isClaudeDesignProject(names)) return null
  const { readFile } = await import('@tauri-apps/plugin-fs')
  const files: Record<string, Uint8Array> = {}
  for (const name of names) files[name] = await readFile(joinFolderPath(path, name))
  const archive = zipSync(files, { level: 0 })
  return new File([archive.slice().buffer], `${folderName(path)}.zip`, { type: 'application/zip' })
}

/** The names in a folder; none in one the app may not read. */
async function namesIn(folder: string) {
  const { readDir } = await import('@tauri-apps/plugin-fs')
  return readDir(folder).catch(() => [])
}

/**
 * Whether a folder holds a design to open: a Kalka folder, one whose first save was cut short, or
 * a project of Claude Design, whose files can sit one folder down. Looks no deeper, since a
 * folder of code can hold a great many files.
 */
export async function holdsProject(folder: string): Promise<boolean> {
  const entries = await namesIn(folder)
  const names = entries.map(({ name }) => name)
  if (names.includes(KALKA_PROJECT_FILE) || names.includes(STAGING_FOLDER)) return true
  for (const { name, isDirectory } of entries) {
    if (!isDirectory || name.startsWith('.') || name === 'node_modules') continue
    const inside = await namesIn(joinFolderPath(folder, name))
    names.push(...inside.map((entry) => `${name}/${entry.name}`))
  }
  return isClaudeDesignProject(names)
}

/**
 * Opens a Kalka folder in a new tab; saving writes back into the folder. A Claude Design
 * project's folder is imported as a new document instead. Desktop only.
 */
export async function openFolderFromPath(path: string): Promise<void> {
  if (!isTauri()) return
  const claudeDesign = await packClaudeDesignFolder(path)
  if (claudeDesign) return openFileInNewTab(claudeDesign)
  await finishInterruptedFolderSave(path)
  await openFileInNewTab(await readKalkaFolderAsFile(path), undefined, path)
  rememberRecentFile(path)
}

/**
 * Shows the tab that has `path` open, if there is one, and returns whether it did. The file itself
 * is never read, so this works for an open document that was since moved or made unreadable, where
 * `openFileFromPath` fails.
 */
export async function activateTabForPath(path: string): Promise<boolean> {
  const tab = await findTabByFileIdentity(getTabsSnapshot(), { handle: null, path })
  // The tab can close while the lookup awaits: `switchTab` then says so, and the file is opened.
  return tab ? switchTab(tab.id) : false
}
