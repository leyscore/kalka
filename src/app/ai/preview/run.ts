import { useEventListener } from '@vueuse/core'

import { createCanvasPreview } from '@/app/ai/preview/canvas'
import { LEAD_LANE, markRunPreview, runAgentId, runPageId } from '@/app/ai/tools/run'
import type { EditorStore } from '@/app/editor/active-store'
import { publishAgentPreview, type AgentPreviewEvent } from '@/app/presence/preview-stream'

/**
 * Shows streamed render and write_html calls on this canvas, with the agent pointing at the
 * newest element. Only render input is published to the room; HTML stays on this device.
 */
export function createRunPreview(store: EditorStore, lane = LEAD_LANE) {
  const preview = createCanvasPreview(store, () => runPageId(store, lane), {
    onFocus: (focus) => markRunPreview(store, focus, lane)
  })
  /** Stops each call's abort listener; the request's signal outlives the calls it covers. */
  const forgetSignals = new Map<string, () => void>()

  function forgetSignal(callId: string): void {
    forgetSignals.get(callId)?.()
    forgetSignals.delete(callId)
  }

  /** Tells the room, once the run has an agent it can be shown under. */
  function publish(event: (agentId: string) => AgentPreviewEvent): void {
    const agentId = runAgentId(store, lane)
    if (agentId) publishAgentPreview(store, event(agentId))
  }

  return {
    html: {
      start: (id: string, signal?: AbortSignal) => preview.start(id, signal, 'write_html'),
      delta: preview.delta,
      finish: preview.finish,
      showing: (id: string) => preview.showingHTML(id)
    },

    start(callId: string, signal?: AbortSignal): void {
      forgetSignal(callId)
      preview.start(callId, signal)
      publish((agentId) => {
        // A stopped call ends its preview here, so it ends everywhere else too.
        const end = () => {
          forgetSignals.delete(callId)
          publishAgentPreview(store, { type: 'finish', agentId, callId })
        }
        if (signal) {
          forgetSignals.set(callId, useEventListener(signal, 'abort', end, { once: true }))
        }
        return { type: 'start', agentId, callId, pageId: runPageId(store, lane) }
      })
    },
    delta(callId: string, text: string): void {
      preview.delta(callId, text)
      publish((agentId) => ({ type: 'delta', agentId, callId, text }))
    },
    finish(callId: string): void {
      forgetSignal(callId)
      preview.finish(callId)
      publish((agentId) => ({ type: 'finish', agentId, callId }))
    },
    clear(): void {
      for (const callId of forgetSignals.keys()) forgetSignal(callId)
      preview.clear()
      publish((agentId) => ({ type: 'clear', agentId }))
    }
  }
}
