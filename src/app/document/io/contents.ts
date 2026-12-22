import type { Editor } from '@kalka/core/editor'
import { exportFigFile } from '@kalka/core/io/formats/fig'
import {
  keepUnchangedKalkaFiles,
  writeKalkaArchive,
  writeKalkaFolder,
  type KalkaFile
} from '@kalka/core/io/formats/kalka'
import { loadCanvasKit } from '@kalka/vue'

import { domRasterize } from '@/app/document/export/dom-raster'
import { readKalkaFolderBeforeSave } from '@/app/document/io/kalka-folder'
import type { SingleFileFormat } from '@/app/document/io/place'
import { writeSnapshotFile } from '@/app/document/recovery/snapshot-file'
import { isTauri } from '@/app/tauri/env'

/** A document as what is stored of it: its bytes in each format Kalka saves. */
export function createDocumentContents(editor: Editor, state: { documentName: string }) {
  function figBytes(
    renderer: Editor['renderer'],
    rasterize?: typeof domRasterize
  ): Promise<Uint8Array> {
    return exportFigFile(editor.graph, {
      ck: renderer?.ck,
      renderer: renderer ?? undefined,
      rasterize,
      pageId: editor.state.currentPageId,
      documentName: state.documentName
    })
  }

  return {
    async file(format: SingleFileFormat): Promise<Uint8Array> {
      if (format === 'kalka') return writeKalkaArchive(editor.graph)
      // The desktop app draws the thumbnail with the browser, as the canvas; elsewhere CanvasKit
      // draws it, loaded for it.
      const renderer = isTauri() ? editor.renderer : await loadCanvasKit(editor)
      return figBytes(renderer, domRasterize)
    },

    /**
     * The files to save into a Kalka folder: what did not change keeps the bytes the folder has,
     * hand edits included, so Git shows only the save's own changes.
     */
    async folder(path: string): Promise<readonly KalkaFile[]> {
      const written = await writeKalkaFolder(editor.graph)
      const kept = await readKalkaFolderBeforeSave(path, written)
      return keepUnchangedKalkaFiles(editor.graph, written, kept)
    },

    /**
     * What recovery keeps: a `.fig`, or a `.kalka` when that cannot be written. Skia draws its
     * thumbnail only when something loaded it already.
     */
    snapshot: () => writeSnapshotFile(editor.graph, () => figBytes(editor.renderer))
  }
}

export type DocumentContents = ReturnType<typeof createDocumentContents>
