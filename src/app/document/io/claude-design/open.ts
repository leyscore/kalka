import {
  claudeDesignFilesFromZip,
  readClaudeDesignProject,
  type ClaudeDesignFile
} from '@kalka/core/io/formats/claude-design'

import { claudeDesignToSceneGraph } from '@/app/document/io/claude-design/import'
import { assertLoaded, carryOutLoad, type LoadReport } from '@/app/document/io/load'
import { placeInEditor, type OpeningEditor } from '@/app/document/io/open'
import { nextFrame } from '@/app/document/io/viewport'
import type { EditorPreparationHandle } from '@/app/editor/preparation/controller'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

/** Imports a Claude Design project, from its exported `.zip` or its files, as a new document. */
export async function openClaudeDesignProject(
  into: OpeningEditor,
  source: File | readonly ClaudeDesignFile[],
  name: string,
  preparation?: EditorPreparationHandle
): Promise<void> {
  const load =
    preparation ?? into.preparationController.begin({ kind: 'claude-design-import', subject: name })
  const report: LoadReport = {
    operation: 'import',
    format: 'dom-css',
    say: (error) => notificationMessages.get().importClaudeDesignFailed({ error })
  }
  const outcome = await carryOutLoad(load, report, async () => {
    load.update({ phase: 'reading', detail: name })
    const files =
      source instanceof File
        ? claudeDesignFilesFromZip(new Uint8Array(await source.arrayBuffer()))
        : source
    const project = readClaudeDesignProject(files)
    await nextFrame()
    const { graph, boards, missingBlobs } = await claudeDesignToSceneGraph(project, {
      signal: load.signal,
      onProgress: ({ board, completed, total }) =>
        load.update({ phase: 'decoding', detail: board || name, completed, total, unit: 'pages' })
    })
    load.signal.throwIfAborted()
    const document = { fileName: `${project.title}.kalka`, format: 'kalka' }
    await placeInEditor(into, { graph, documentName: project.title, source: document }, load)
    const messages = notificationMessages.get()
    if (missingBlobs.length > 0)
      toast.error(messages.claudeDesignMissingUploads({ count: missingBlobs.length }))
    else toast.info(messages.importedClaudeDesign({ count: boards }))
  })
  assertLoaded(outcome)
}
