import { useFileDialog } from '@vueuse/core'
import { uniq } from 'es-toolkit/array'
import { zipSync } from 'fflate'

import { BUILTIN_IO_FORMATS, IORegistry } from '@kalka/core/io'
import { isClaudeDesignProject } from '@kalka/core/io/formats/claude-design'
import { menuMessages } from '@kalka/vue'

import { setKalkaOpenFileHandler } from '@/app/browser-bridge'
import {
  resolveBrowserFileURL,
  MAX_REMOTE_DOCUMENT_BYTES,
  readBoundedBody
} from '@/app/document/io/browser'
import {
  canHoldKalkaFolder,
  chooseKalkaFolder,
  chooseNewKalkaFolder,
  finishInterruptedFolderSave,
  folderName,
  joinFolderPath,
  listFolderFiles,
  readKalkaFolderAsFile
} from '@/app/document/io/kalka-folder'
import { capturedPageDocument, captureWebPage } from '@/app/document/io/web/capture'
import {
  inlineWebPage,
  isWebPageResponse,
  PageReaderError,
  readThroughPageReader,
  webPageFileName
} from '@/app/document/io/web/page'
import { offerDocumentPreview } from '@/app/document/preview'
import { getActiveEditorStoreOrNull, type EditorStore } from '@/app/editor/active-store'
import { offerDesignSystem } from '@/app/editor/design-system'
import { notificationMessages } from '@/app/i18n/notifications'
import { rememberImportedSite } from '@/app/project/references'
import { rememberRecentFile } from '@/app/recent-files'
import { appPreferences } from '@/app/settings/preferences/store'
import { toast } from '@/app/shell/ui'
import { getTabsSnapshot, openFileInNewTab, switchTab } from '@/app/tabs'
import { findTabByFileIdentity } from '@/app/tabs/open/identity'
import { isTauri } from '@/app/tauri/env'
import { tauriFetch } from '@/app/tauri/http'
import { IS_BROWSER } from '@/constants'

const io = new IORegistry(BUILTIN_IO_FORMATS)
const DOM_DOCUMENT_EXTENSIONS = ['html', 'htm', 'xhtml'] as const
/** An exported Claude Design project. */
const CLAUDE_DESIGN_EXTENSION = 'zip'
const READABLE_DOCUMENT_EXTENSIONS = uniq([
  ...io.listReadableFormats().flatMap((format) => format.extensions),
  ...DOM_DOCUMENT_EXTENSIONS,
  CLAUDE_DESIGN_EXTENSION
])
const DESIGN_FILE_ACCEPT = READABLE_DOCUMENT_EXTENSIONS.map((extension) => `.${extension}`).join(
  ','
)

const fileDialog = useFileDialog({
  accept: DESIGN_FILE_ACCEPT,
  multiple: true,
  reset: true
})

fileDialog.onChange((files) => {
  if (!files) return
  void openDesignFileBatch(
    files,
    (file) => file.name,
    (file) => openDesignFile(file)
  )
})

const claudeDesignDialog = useFileDialog({
  accept: `.${CLAUDE_DESIGN_EXTENSION}`,
  multiple: false,
  reset: true
})

claudeDesignDialog.onChange((files) => {
  if (!files) return
  void openDesignFileBatch(
    files,
    (file) => file.name,
    (file) => openFileInNewTab(file)
  )
})

/**
 * Opens a picked or dropped document in a new tab, rejecting formats Kalka cannot read.
 * A file system handle, when the browser provides one, lets the tab save back to the file.
 */
export function openDesignFile(file: File, handle?: FileSystemFileHandle): Promise<void> {
  assertSupportedDesignFile(file.name)
  return openFileInNewTab(file, handle)
}

if (IS_BROWSER && 'window' in globalThis) {
  setKalkaOpenFileHandler(async (path: string) => {
    await openBrowserFileFromURL(resolveBrowserFileURL(path))
  })
}

/**
 * A link the browser could not read: the site refuses other sites, or cannot be reached.
 * `reachable: false` when it is known the site did not answer at all.
 */
export class RemoteFileUnreachableError extends Error {
  readonly reachable: boolean | null
  constructor(
    url: URL,
    cause: TypeError,
    { reachable = null }: { reachable?: boolean | null } = {}
  ) {
    super(`Failed to fetch ${url.href}`, { cause })
    this.name = 'RemoteFileUnreachableError'
    this.reachable = reachable
  }
}

/** A link the page reader read, but whose reply is no page: a design file the site refuses others. */
export class RemoteFileNotPageError extends Error {
  constructor(url: URL) {
    super(`Not a web page: ${url.href}`)
    this.name = 'RemoteFileNotPageError'
  }
}

/** What a page reader's refusal means for the person: the site is gone, or the link is no page. */
function remotePageError(url: URL, error: PageReaderError): Error {
  if (error.reason === 'not-a-page') return new RemoteFileNotPageError(url)
  if (error.reason === 'unreachable')
    return new RemoteFileUnreachableError(url, new TypeError(error.message), { reachable: false })
  return error
}

/** A link that answered with an error status rather than a file. */
export class RemoteFileStatusError extends Error {
  constructor(
    readonly status: number,
    statusText: string
  ) {
    super(`Failed to fetch file: ${status} ${statusText}`)
    this.name = 'RemoteFileStatusError'
  }
}

/**
 * How a link is read: the desktop app asks its main process, which no site's cross-origin rules
 * stop. A browser reads the link itself, and when the site does not let other sites read it, asks
 * the web app's page reader on its own origin, which reads web pages and their stylesheets.
 */
async function remoteFetch(input: URL, init?: RequestInit): Promise<Response> {
  if (isTauri()) return tauriFetch(input, init, MAX_REMOTE_DOCUMENT_BYTES, REMOTE_FETCH_TIMEOUT_MS)
  try {
    return await fetch(input, init)
  } catch (error) {
    // "Failed to fetch" is all a browser says, whether the site refused or could not be reached.
    if (!(error instanceof TypeError) || init?.signal?.aborted) throw error
    const read = await readThroughPageReader(input, init, window.location.origin).catch(
      (failure: unknown) => {
        if (failure instanceof PageReaderError) throw failure
        return null
      }
    )
    if (!read) throw error
    return read
  }
}

/** How long the desktop app waits for a link to answer in full. */
const REMOTE_FETCH_TIMEOUT_MS = 60_000

/**
 * Fetches a document over HTTP and opens it in a new tab: a `.fig`, `.pen` or `.html` file, or a
 * web page, which imports as layers with the stylesheets it links (`@/app/document/io/web/page`).
 */
export async function openBrowserFileFromURL(url: URL, init?: RequestInit): Promise<void> {
  // The cap needs a controller of its own, so a caller's signal is combined with it
  // rather than replaced: dropping it would leave the caller unable to cancel.
  const controller = new AbortController()
  const signal = init?.signal
    ? AbortSignal.any([init.signal, controller.signal])
    : controller.signal
  const response = await remoteFetch(url, { ...init, signal }).catch((error: unknown) => {
    // The browser says only "Failed to fetch" for a site that refuses the read or cannot be reached.
    if (error instanceof TypeError) throw new RemoteFileUnreachableError(url, error)
    if (error instanceof PageReaderError) throw remotePageError(url, error)
    throw error
  })
  if (!response.ok) throw new RemoteFileStatusError(response.status, response.statusText)
  const bytes = await readBoundedBody(response, MAX_REMOTE_DOCUMENT_BYTES, {
    onExceeded: () => controller.abort()
  })
  if (bytes.byteLength === 0) {
    throw new Error('Failed to fetch file: the response carried no body')
  }
  // A redirect may have moved the page: its own addresses are relative to where it ended up.
  const finalURL = response.url ? new URL(response.url) : url
  const name = decodeURIComponent(url.pathname.split('/').pop() ?? '')
  // On the desktop the link is no path to save to, so the tab keeps none.
  const sourcePath = isTauri() ? undefined : url.href
  if (isWebPageResponse(finalURL, response.headers.get('content-type'), name)) {
    // A browser builds the page as its scripts draw it; its server's HTML is what is left without.
    const captured = await captureWebPage(finalURL, signal)
    const page = captured
      ? await capturedPageDocument(captured, remoteFetch, signal)
      : await inlineWebPage(new TextDecoder().decode(bytes), finalURL, remoteFetch, signal)
    const fileName = webPageFileName(finalURL)
    const file = new File([page], fileName, { type: 'text/html' })
    await openFileInNewTab(file, undefined, sourcePath)
    // A site opened from its link is where a design system most often starts.
    const store = getActiveEditorStoreOrNull()
    if (store) {
      rememberImportedSite(store, finalURL)
      offerDesignSystem(store, fileName.replace(/\.html$/, ''))
    }
    return
  }
  assertSupportedDesignFile(name)
  const file = new File([bytes], name, { type: 'application/octet-stream' })
  await openFileInNewTab(file, undefined, sourcePath)
}

function isSupportedDesignFile(fileName: string): boolean {
  const lowerName = fileName.toLowerCase()
  return (
    io.findReader(fileName) !== null ||
    lowerName.endsWith(`.${CLAUDE_DESIGN_EXTENSION}`) ||
    DOM_DOCUMENT_EXTENSIONS.some((extension) => lowerName.endsWith(`.${extension}`))
  )
}

function assertSupportedDesignFile(fileName: string): void {
  if (!isSupportedDesignFile(fileName)) {
    throw new Error(`Unsupported document format: ${fileName}`)
  }
}

export async function openDesignFileBatch<T>(
  items: Iterable<T>,
  displayName: (item: T) => string,
  openItem: (item: T) => Promise<void>
): Promise<void> {
  for (const item of items) {
    try {
      await openItem(item)
    } catch (error) {
      const name = displayName(item)
      const detail = error instanceof Error ? error.message : String(error)
      console.error(`Failed to open ${name}:`, error)
      toast.error(notificationMessages.get().openFileFailed({ name, error: detail }))
    }
  }
}

export async function readTauriDesignFile(path: string): Promise<File> {
  assertSupportedDesignFile(path)
  const { readFile } = await import('@tauri-apps/plugin-fs')
  const bytes = await readFile(path)
  return new File([bytes], path.split('/').pop() ?? 'file.fig')
}

export async function chooseTauriOpenPaths(): Promise<string[]> {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const paths = await open({
    filters: [{ name: 'Design file', extensions: READABLE_DOCUMENT_EXTENSIONS }],
    multiple: true
  })
  if (!paths) return []
  return typeof paths === 'string' ? [paths] : paths
}

export async function openFileFromPath(path: string) {
  if (!isTauri()) return
  const { stat } = await import('@tauri-apps/plugin-fs')
  // A recent document can be a Kalka folder as well as a file.
  const info = await stat(path)
  if (info.isDirectory) {
    await openFolderFromPath(path)
    return
  }
  // What the document showed last time stands on screen while the file is read and decoded.
  if (appPreferences.value.rendering.instantPreviews) {
    offerDocumentPreview({ path, size: info.size, modifiedAt: info.mtime?.getTime() ?? 0 })
  }
  const file = await readTauriDesignFile(path)
  await openFileInNewTab(file, undefined, path)
  rememberRecentFile(path)
}

/**
 * A folder exported from Claude Design, as one archive, or null for any other folder. A Kalka
 * folder has its own `project.json`; the export's index is `canvas.json`.
 */
async function readClaudeDesignFolderAsFile(path: string): Promise<File | null> {
  const paths = await listFolderFiles(path)
  if (paths.includes('project.json') || !isClaudeDesignProject(paths)) return null
  const { readFile } = await import('@tauri-apps/plugin-fs')
  const files: Record<string, Uint8Array> = {}
  for (const file of paths) files[file] = await readFile(joinFolderPath(path, file))
  const archive = zipSync(files, { level: 0 })
  return new File([archive.slice().buffer], `${folderName(path)}.zip`, { type: 'application/zip' })
}

/**
 * Opens a Kalka folder in a new tab; saving writes back into the folder. A Claude Design
 * project's folder is imported as a new document instead. Desktop only.
 */
export async function openFolderFromPath(path: string) {
  if (!isTauri()) return
  const claudeDesign = await readClaudeDesignFolderAsFile(path)
  if (claudeDesign) {
    await openFileInNewTab(claudeDesign)
    return
  }
  await finishInterruptedFolderSave(path)
  const file = await readKalkaFolderAsFile(path)
  await openFileInNewTab(file, undefined, path)
  rememberRecentFile(path)
}

export async function openFolderDialog() {
  if (!isTauri()) return
  const path = await chooseKalkaFolder(menuMessages.get().openFolder.replace('…', ''))
  if (!path) return
  await openDesignFileBatch([path], (item) => item, openFolderFromPath)
}

/** Saves the active document as a new Kalka folder the user names, and keeps it there. */
export async function saveAsFolderDialog(store: EditorStore) {
  if (!isTauri()) return
  const path = await chooseNewKalkaFolder(
    menuMessages.get().saveAsFolder.replace('…', ''),
    store.state.documentName
  )
  if (!path) return
  if (!(await canHoldKalkaFolder(path))) {
    toast.error(notificationMessages.get().folderHoldsOtherFiles({ name: folderName(path) }))
    return
  }
  if (await store.saveKalkaFolderToPath(path)) rememberRecentFile(path)
}

/**
 * Focuses the tab already showing `path` without touching the disk. False when no tab
 * holds it, which lets a caller fall back to opening the file. `openFileFromPath` would
 * also land on the existing tab, but only after re-reading the file, so a document that
 * moved or lost its permissions since it opened would reject instead of being focused.
 */
export async function activateTabForPath(path: string): Promise<boolean> {
  const tab = await findTabByFileIdentity(getTabsSnapshot(), { handle: null, path })
  if (!tab) return false
  // The tab can close while the identity lookup awaits, and `switchTab` then does nothing:
  // reporting success here would make the caller skip opening the file.
  return switchTab(tab.id)
}

export async function openFileDialog() {
  if (isTauri()) {
    const paths = await chooseTauriOpenPaths()
    await openDesignFileBatch(paths, (path) => path.split(/[/\\]/).pop() ?? path, openFileFromPath)
    return
  }

  if (window.showOpenFilePicker) {
    try {
      const handles = await window.showOpenFilePicker({
        multiple: true,
        types: [
          {
            description: 'Design file',
            accept: {
              'application/octet-stream': ['.fig'],
              'application/json': ['.pen'],
              'text/html': ['.html', '.htm'],
              'application/xhtml+xml': ['.xhtml'],
              'text/plain': ['.pen'],
              'application/zip': ['.kalka', '.zip']
            }
          }
        ]
      })
      await openDesignFileBatch(
        handles,
        (handle) => handle.name,
        async (handle) => {
          const file = await handle.getFile()
          assertSupportedDesignFile(file.name)
          await openFileInNewTab(file, handle)
        }
      )
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }

  fileDialog.open()
}

export async function importFileDialog() {
  await openFileDialog()
}

/**
 * Imports a Claude Design project from the `.zip` it exports to. The desktop app opens an
 * unpacked project's folder through Open Folder.
 */
export async function importClaudeDesignDialog() {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const picked = await open({
      filters: [{ name: 'Claude Design project', extensions: [CLAUDE_DESIGN_EXTENSION] }],
      multiple: false
    })
    if (typeof picked !== 'string') return
    await openDesignFileBatch(
      [picked],
      (item) => item.split(/[/\\]/).pop() ?? item,
      openFileFromPath
    )
    return
  }
  claudeDesignDialog.open()
}
