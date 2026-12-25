import { launchReadiness, type SiteFramework } from '@kalka/core/io/formats/site'
import { useLaunchMessages, useSceneComputed } from '@kalka/vue'

import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import { getActiveEditorStore, type EditorStore } from '@/app/editor/active-store'
import { useLeftPanel } from '@/app/shell/left-panel/use'

import { launchDialog } from './dialog'

/** Told to the model after the person's request, which says nothing of the tools. */
const TOOLS_TO_USE =
  'Read what is missing with get_launch_details, look at the pages and the images, then write it ' +
  'all with one call of set_launch_details. When these are not in your list, call them with ' +
  'run_tool. Write in the language of the pages. Do not change the design.'

/** What the Prepare for launch dialog shows and does. */
export function useLaunch(store: EditorStore) {
  const messages = useLaunchMessages()
  const { show } = useLeftPanel()
  const readiness = useSceneComputed(() => launchReadiness(store.graph))

  return {
    readiness,

    /** Lists what the design check finds, beside the canvas. */
    checkDesign() {
      launchDialog.open.value = false
      show('lint')
    },

    /** Has the agent write what is missing. */
    askAgent() {
      const request = messages.value.askAgentRequest
      launchDialog.open.value = false
      queueChatPrompt(getActiveEditorStore(), `${request}\n\n${TOOLS_TO_USE}`, {
        displayText: request
      })
      show('ai')
    },

    exportSite: (formatId: SiteFramework) =>
      store.exportTargets([{ target: { scope: 'document' }, formatId }])
  }
}
