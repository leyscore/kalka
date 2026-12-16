import type { EditorStore } from '@/app/editor/session/create'
import type { NavigationRecording, NavigationRecorder } from '@/app/performance/navigation/recorder'
import { startNavigationRecorder } from '@/app/performance/navigation/recorder'
import { canvasScenesSettled } from '@/app/presence/canvas-scene'

export interface NavigationBenchmarkHooks {
  startRecording: (name: string) => void
  waitForSettlement: (timeoutMs?: number) => Promise<void>
  stopRecording: () => NavigationRecording
}

let recorder: NavigationRecorder | null = null

/** Whether the canvas shows the current view: every pane's scene with nothing left to apply. */
function rendererSettled(store: EditorStore): boolean {
  return canvasScenesSettled(store) === true
}

export function createNavigationBenchmarkHooks(store: EditorStore): NavigationBenchmarkHooks {
  return {
    startRecording(name) {
      if (recorder) throw new Error('A navigation recording is already active')
      const canvas = document.querySelector<HTMLCanvasElement>('[data-test-id="canvas-element"]')
      if (!canvas) throw new Error('Canvas element not found')
      recorder = startNavigationRecorder(canvas, name, {
        panX: store.state.panX,
        panY: store.state.panY,
        zoom: store.state.zoom
      })
    },
    async waitForSettlement(timeoutMs = 30_000) {
      await new Promise<void>((resolve, reject) => {
        let frameId: number | null = null
        let finished = false
        const finish = (result: 'resolve' | 'reject', error?: Error) => {
          if (finished) return
          finished = true
          if (frameId !== null) cancelAnimationFrame(frameId)
          clearTimeout(timeout)
          if (result === 'resolve') resolve()
          else reject(error ?? new Error('Navigation settlement failed'))
        }
        const timeout = setTimeout(() => {
          finish(
            'reject',
            new Error(
              `Navigation renderer did not settle within ${timeoutMs} ms: ${JSON.stringify({
                navigationPhase: store.state.navigation.phase,
                domScene: canvasScenesSettled(store)
              })}`
            )
          )
        }, timeoutMs)
        const check = () => {
          const settled = store.state.navigation.phase === 'idle' && rendererSettled(store)
          if (settled) {
            finish('resolve')
            return
          }
          frameId = requestAnimationFrame(check)
        }
        frameId = requestAnimationFrame(check)
      })
    },
    stopRecording() {
      if (!recorder) throw new Error('No navigation recording is active')
      const result = recorder.stop()
      recorder = null
      return result
    }
  }
}
