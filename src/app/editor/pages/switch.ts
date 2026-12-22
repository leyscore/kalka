import { TimeoutError } from 'es-toolkit/error'

import type { Editor } from '@kalka/core/editor'

import type {
  EditorPreparationController,
  EditorPreparationHandle
} from '@/app/editor/preparation/controller'
import type { EditorPreparationProgress } from '@/app/editor/preparation/types'
import { notificationMessages } from '@/app/i18n/notifications'
import { errorFacts } from '@/app/runtime/error'
import { toast } from '@/app/shell/ui'

export interface PageSwitchOptions {
  /** The work this switch is the end of, such as opening a document. It says how it went. */
  preparation?: EditorPreparationHandle
  /** Shows the first artboards of a large page before the rest. */
  partial?: boolean
}

/** What a page's preparation counts in each phase. */
const COUNTED: Partial<Record<string, EditorPreparationProgress['unit']>> = {
  'resolving-fonts': 'fonts',
  'populating-page': 'pages'
}

/** Goes from one page to another once the canvas can show it whole. */
export function createPageSwitch(editor: Editor, preparations: EditorPreparationController) {
  async function show(pageId: string, load: EditorPreparationHandle, partial?: boolean) {
    const page = editor.graph.getNode(pageId)
    const ready = await editor.preparePage(pageId, {
      partial,
      signal: load.signal,
      onProgress: (step) => load.update({ ...step, unit: COUNTED[step.phase] })
    })
    load.signal.throwIfAborted()
    // The page is gone, or the document is on its way to another.
    if (!ready) return
    editor.commitPageSwitch(ready)
    load.update({ phase: 'preparing-render', detail: page?.name })
    await load.shown(editor.state.sceneVersion)
    load.signal.throwIfAborted()
  }

  return async function switchPage(
    pageId: string,
    { preparation, partial }: PageSwitchOptions = {}
  ): Promise<void> {
    if (preparation) return show(pageId, preparation, partial)

    const load = preparations.begin({
      kind: 'page-switch',
      phase: 'populating-page',
      subject: editor.graph.getNode(pageId)?.name
    })
    try {
      await show(pageId, load, partial)
      load.complete()
    } catch (error) {
      // Aborted by a newer switch, which now owns the screen: this is not a failure to report.
      if (load.signal.aborted) return
      const canvasIsLate = error instanceof TimeoutError
      load.fail(canvasIsLate ? 'render-failed' : 'layout-failed')
      if (canvasIsLate) {
        const { message } = errorFacts(error)
        toast.error(notificationMessages.get().operationFailed({ error: message }))
      }
      throw error
    }
  }
}
