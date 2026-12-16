import { useEventListener } from '@vueuse/core'

import { createCanvasPreview } from '@/app/ai/preview/canvas'
import { LEAD_LANE, markRunPreview, runAgentId, runPageId } from '@/app/ai/tools/run'
import type { EditorStore } from '@/app/editor/active-store'
import { publishAgentPreview } from '@/app/presence/preview-stream'

/**
 * Shows streamed render and write_html calls on this canvas, with the agent pointing at the
 * newest element. Only render input is published to the room.
 */
export function createRunPreview(store: EditorStore, lane = LEAD_LANE) {
  const preview = createCanvasPreview(store, () => runPageId(store, lane), {
    onFocus: (focus) => markRunPreview(store, focus, lane)
  })

  /** Stops each call's abort listener; the request's signal outlives the calls it covers. */
  const stopAbortListeners = new Map<string, () => void>()

  function stopAbortListener(callId: string): void {
    stopAbortListeners.get(callId)?.()
    stopAbortListeners.delete(callId)
  }

  return {
    // Only render JSX belongs on the collaboration channel. HTML stays on this device.
    html: {
      start: (id: string, signal?: AbortSignal) => preview.start(id, signal, 'write_html'),
      delta: preview.delta,
      finish: preview.finish,
      showing: (id: string) => preview.showingHTML(id)
    },
    start(callId: string, signal?: AbortSignal): void {
      preview.start(callId, signal)
      const agentId = runAgentId(store, lane)
      if (!agentId) return
      publishAgentPreview(store, { type: 'start', agentId, callId, pageId: runPageId(store, lane) })
      // A stopped call ends its preview here, so it ends everywhere else too.
      if (signal) {
        stopAbortListener(callId)
        stopAbortListeners.set(
          callId,
          useEventListener(
            signal,
            'abort',
            () => {
              stopAbortListeners.delete(callId)
              publishAgentPreview(store, { type: 'finish', agentId, callId })
            },
            { once: true }
          )
        )
      }
    },
    delta(callId: string, text: string): void {
      preview.delta(callId, text)
      const agentId = runAgentId(store, lane)
      if (agentId) publishAgentPreview(store, { type: 'delta', agentId, callId, text })
    },
    finish(callId: string): void {
      stopAbortListener(callId)
      preview.finish(callId)
      const agentId = runAgentId(store, lane)
      if (agentId) publishAgentPreview(store, { type: 'finish', agentId, callId })
    },
    clear(): void {
      for (const stop of stopAbortListeners.values()) stop()
      stopAbortListeners.clear()
      preview.clear()
      const agentId = runAgentId(store, lane)
      if (agentId) publishAgentPreview(store, { type: 'clear', agentId })
    }
  }
}
