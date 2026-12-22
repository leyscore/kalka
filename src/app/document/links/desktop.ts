import { notificationMessages } from '@/app/i18n/notifications'
import { activateTabForPath, chooseTauriOpenPaths, openFileFromPath } from '@/app/shell/menu/files'

import { quoted, showLinkedLayer, type LinkActions } from './layer'

/** `kalka://open?file=<relative path>&node=<layer name>` */
export interface DesktopLink {
  path: string
  node?: string
}

export interface DesktopLinkActions extends LinkActions {
  /** Absolute paths of the documents open in tabs. */
  openPaths: () => string[]
}

/** What following a link asks of the desktop, passed in by tests. */
export interface DesktopFiles {
  choosePaths: () => Promise<string[]>
  openPath: (path: string) => Promise<void>
  /** Shows the tab that has the file. False when none does. */
  activateTab: (path: string) => Promise<boolean>
  /**
   * Whether a path ends with the link's, compared by whole parts. The filesystem decides, asked
   * by the desktop: `Design/A.fig` and `design/a.fig` are one file on macOS and Windows, two on
   * Linux.
   */
  endsWith: (path: string, relative: string) => Promise<boolean>
}

const desktopFiles: DesktopFiles = {
  choosePaths: chooseTauriOpenPaths,
  openPath: openFileFromPath,
  activateTab: activateTabForPath,
  async endsWith(candidate, suffix) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<boolean>('path_matches_suffix', { candidate, suffix })
  }
}

/** The first of the paths that is the file a link names. */
async function pathOfLink(
  link: DesktopLink,
  paths: readonly string[],
  { endsWith }: DesktopFiles
): Promise<string | null> {
  for (const path of paths) if (await endsWith(path, link.path)) return path
  return null
}

/**
 * Follows a `kalka://` link. Its path starts inside a project, wherever that is on this computer:
 * the document is one open in a tab whose path ends with it, or else a file the person picks,
 * which must end with it too. Nothing else is read, whatever the link says.
 */
export async function openDesktopLink(
  link: DesktopLink,
  actions: DesktopLinkActions,
  files: DesktopFiles = desktopFiles
): Promise<void> {
  const messages = notificationMessages.get()
  const file = quoted(link.path)
  const open = await pathOfLink(link, actions.openPaths(), files)
  if (open) {
    // Shown rather than read again, which would fail for a file moved since it opened. The tab can
    // close before it is shown; the file is opened then.
    if (!(await files.activateTab(open))) await files.openPath(open)
  } else {
    actions.notify(messages.deepLinkLocateFile({ file }), 'info')
    const picked = await files.choosePaths()
    const found = await pathOfLink(link, picked, files)
    if (!found) {
      const message =
        picked.length === 0
          ? messages.deepLinkPickerDismissed
          : messages.deepLinkCancelled({ file })
      actions.notify(message, 'info')
      return
    }
    await files.openPath(found)
  }
  await showLinkedLayer(link.node, link.path, actions)
}
