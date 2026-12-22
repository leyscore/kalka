import { openDocuments, openFileFromPath } from '@/app/shell/menu/files'
import { pathName } from '@/app/shell/open-files/path'

import { openDesktopLink, type DesktopLink, type DesktopLinkActions } from './desktop'

/**
 * A file the desktop was asked to open, queued until the editor can: double-clicked, given to the
 * app when it started, or named by a link. The desktop says which, as a path alone does not: a
 * link's is relative to a project, never to where the app runs.
 */
export interface QueuedFile extends DesktopLink {
  deepLink: boolean
}

interface QueueOpeners {
  openPath: (path: string) => Promise<void>
  openLink: (link: DesktopLink, actions: DesktopLinkActions) => Promise<void>
}

const OPENERS: QueueOpeners = { openPath: openFileFromPath, openLink: openDesktopLink }

/** Opens what is queued, in order. One that fails is reported, and the rest still open. */
export function openQueuedFiles(
  files: readonly QueuedFile[],
  actions: DesktopLinkActions,
  { openPath, openLink }: QueueOpeners = OPENERS
): Promise<void> {
  return openDocuments(
    files.map(({ deepLink, path, node }) => ({
      name: pathName(path),
      open: () => (deepLink ? openLink({ path, node }, actions) : openPath(path))
    }))
  )
}
