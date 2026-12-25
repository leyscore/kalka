import { useTimeoutFn } from '@vueuse/core'

import type { Editor } from '@kalka/core/editor'
import { figThumbnail } from '@kalka/core/io/formats/fig'

import { domRasterize } from '@/app/document/export/dom-raster'
import type { DocumentPlace } from '@/app/document/io/place'
import { cacheRecentFileThumbnail } from '@/app/recent-files/thumbnails'
import { isTauri } from '@/app/tauri/env'

/** How long saves must stop before the picture is drawn again: autosave can run every moment. */
const QUIET_MS = 10_000

type PicturedEditor = Pick<Editor, 'graph'> & { state: { currentPageId: string } }

async function drawPicture(path: string, { graph, state }: PicturedEditor): Promise<void> {
  const pageId = state.currentPageId
  const { png, region } = await figThumbnail(graph, { pageId, rasterize: domRasterize })
  if (region.width > 0) await cacheRecentFileThumbnail(path, png)
}

/**
 * Draws and keeps the picture Home shows of a Kalka folder or a `.kalka` file: unlike a `.fig`,
 * neither carries one. It shows the page in view, as the thumbnail in a saved `.fig` does.
 */
export function keepKalkaPicture(path: string, editor: PicturedEditor): void {
  if (!isTauri()) return
  drawPicture(path, editor).catch((error: unknown) => {
    console.warn('[Recent files] Could not keep the picture of a Kalka file', error)
  })
}

/** The path of what holds the document in Kalka's own format on this computer. */
function kalkaPath(place: DocumentPlace): string | null {
  if (place.kind === 'folder') return place.path
  return place.kind === 'file' && place.format === 'kalka' ? place.path : null
}

/** Keeps the picture in step with the saves of one document: the first at once, then in pauses. */
export function createHomePicture(editor: PicturedEditor) {
  let pictured: string | null = null
  const quiet = useTimeoutFn(
    () => {
      if (pictured) keepKalkaPicture(pictured, editor)
    },
    QUIET_MS,
    { immediate: false }
  )

  return {
    saved(place: DocumentPlace): void {
      const path = kalkaPath(place)
      if (path && path === pictured) {
        quiet.start()
        return
      }
      quiet.stop()
      pictured = path
      if (path) keepKalkaPicture(path, editor)
    },
    dispose: quiet.stop
  }
}
