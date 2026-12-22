import { TimeoutError } from 'es-toolkit/error'
import { withTimeout } from 'es-toolkit/promise'

import type { EditorStore } from '@/app/editor/session/create'
import { canvasScenesSettled } from '@/app/presence/canvas-scene'

import { startNavigationRecorder, type NavigationRecording } from './recorder'

/** What the navigation benchmark drives the page with, as `kalka.test.navigation`. */
export interface NavigationBenchmarkHooks {
  startRecording: (name: string) => void
  /** Resolves once the canvas shows the view the last gesture left, with nothing left to apply. */
  waitForSettlement: (timeoutMs?: number) => Promise<void>
  stopRecording: () => NavigationRecording
}

/** Ends the recording under way; one at a time, whichever document it was started from. */
let endRecording: (() => NavigationRecording) | null = null

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

/** The canvas of the active tab; tabs behind it keep none. */
function shownCanvas(): HTMLCanvasElement {
  const canvas = document.querySelector('[data-test-id="canvas-element"]')
  if (canvas instanceof HTMLCanvasElement) return canvas
  throw new Error('Canvas element not found')
}

export function createNavigationBenchmarkHooks(store: EditorStore): NavigationBenchmarkHooks {
  const progress = () => ({
    navigationPhase: store.state.navigation.phase,
    domScene: canvasScenesSettled(store)
  })

  return {
    startRecording(name) {
      if (endRecording) throw new Error('A navigation recording is already active')
      const { panX, panY, zoom } = store.state
      endRecording = startNavigationRecorder(shownCanvas(), name, { panX, panY, zoom })
    },

    async waitForSettlement(timeoutMs = 30_000) {
      const waiting = new AbortController()
      const settle = async () => {
        while (!waiting.signal.aborted) {
          await nextFrame()
          const { navigationPhase, domScene } = progress()
          if (navigationPhase === 'idle' && domScene) return
        }
      }
      try {
        await withTimeout(settle, timeoutMs, { signal: waiting.signal })
      } catch (error) {
        if (!(error instanceof TimeoutError)) throw error
        const reached = JSON.stringify(progress())
        throw new Error(`Navigation renderer did not settle within ${timeoutMs} ms: ${reached}`)
      } finally {
        waiting.abort()
      }
    },

    stopRecording() {
      const recording = endRecording?.()
      if (!recording) throw new Error('No navigation recording is active')
      endRecording = null
      return recording
    }
  }
}
