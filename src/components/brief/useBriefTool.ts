import { computed } from 'vue'

import { briefSession, cancelBrief, startBrief, stopBrief } from '@/app/brief/walkthrough'
import { useEditorStore } from '@/app/editor/active-store'

/** Recording a brief of the open document: whether one is on, and starting or finishing it. */
export function useBriefTool() {
  const store = useEditorStore()
  const session = briefSession()

  function toggle() {
    const current = session.value
    if (!current) {
      void startBrief(store)
      return
    }
    if (current.store !== store) return
    if (current.phase === 'recording') void stopBrief()
    else if (current.phase !== 'review' && current.phase !== 'transcribing') cancelBrief()
  }

  return { active: computed(() => session.value?.store === store), toggle }
}
