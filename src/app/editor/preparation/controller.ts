import { noop } from 'es-toolkit'
import { withTimeout } from 'es-toolkit/promise'

import { recordPreparationOutcome } from '@/app/diagnostics'

import type {
  EditorPreparation,
  EditorPreparationCancelReason,
  EditorPreparationFailureCode,
  EditorPreparationKind,
  EditorPreparationPhase,
  EditorPreparationProgress
} from './types'

/** How long the canvas has to show what is ready. */
const SHOW_TIMEOUT_MS = 10_000

export type PreparationOutcome = Parameters<typeof recordPreparationOutcome>[0]

/** The step a preparation is at. What it leaves out is no longer shown. */
export interface PreparationStep extends Partial<Record<'completed' | 'total', number | null>> {
  phase: EditorPreparationPhase
  detail?: string | null
  unit?: EditorPreparationProgress['unit']
}

function progressOf({ completed, total, unit = 'fonts' }: PreparationStep) {
  return typeof completed === 'number' && total ? { completed, total, unit } : null
}

export interface PreparationsOptions {
  showTimeoutMs?: number
  /** Told once how each preparation ended. */
  onEnd?: (outcome: PreparationOutcome) => void
}

/**
 * Makes a document ready to be seen: opened, reloaded, moved to another page. It does one of these
 * at a time, and the next one stops the one before it.
 */
export function createEditorPreparationController(
  state: { preparation: EditorPreparation | null },
  { showTimeoutMs = SHOW_TIMEOUT_MS, onEnd = recordPreparationOutcome }: PreparationsOptions = {}
) {
  let stopCurrent: (reason: EditorPreparationCancelReason) => void = noop
  /** The newest scene the canvas has shown, and what waits for a newer one. */
  let shownVersion = -1
  let awaited: { version: number; go: () => void } | null = null

  function letGo(): void {
    awaited?.go()
    awaited = null
  }

  return {
    /** Starts one. Its `signal` aborts as soon as there is no use in going on. */
    begin(what: {
      kind: EditorPreparationKind
      phase?: EditorPreparationPhase
      subject?: string | null
    }) {
      stopCurrent('superseded')
      const startedAt = performance.now()
      const { kind, subject = null } = what
      let phase = what.phase ?? 'reading'
      let isOver = false
      const stopped = new AbortController()
      state.preparation = { kind, subject, phase, detail: null, progress: null }

      function end(
        outcome: PreparationOutcome['outcome'],
        why: Partial<Pick<PreparationOutcome, 'cancellationReason' | 'failureCode'>> = {}
      ): void {
        if (isOver) return
        isOver = true
        stopCurrent = noop
        if (outcome === 'cancelled') stopped.abort()
        letGo()
        state.preparation = null
        const durationMs = performance.now() - startedAt
        const unexplained = { cancellationReason: null, failureCode: null }
        onEnd({ kind, outcome, terminalPhase: phase, durationMs, ...unexplained, ...why })
      }
      const cancel = (cancellationReason: EditorPreparationCancelReason = 'user') =>
        end('cancelled', { cancellationReason })
      stopCurrent = cancel

      return {
        signal: stopped.signal,
        update(step: PreparationStep): void {
          if (isOver) return
          phase = step.phase
          const { detail = null } = step
          state.preparation = { kind, subject, phase, detail, progress: progressOf(step) }
        },
        /**
         * Waits until the canvas has shown this version of the scene, or the preparation is over.
         * A canvas that takes too long is a `TimeoutError`.
         */
        async shown(version: number): Promise<void> {
          if (isOver || shownVersion >= version) return
          await withTimeout(
            () =>
              new Promise<void>((resolve) => {
                awaited = { version, go: resolve }
              }),
            showTimeoutMs
          )
        },
        complete: () => end('completed'),
        fail: (failureCode: EditorPreparationFailureCode) => end('failed', { failureCode }),
        cancel
      }
    },

    /** The canvas has shown this version of the scene. */
    acknowledgePresentation(version: number): void {
      shownVersion = Math.max(shownVersion, version)
      if (awaited && awaited.version <= shownVersion) letGo()
    },

    dispose: () => stopCurrent('tab-closed')
  }
}

export type EditorPreparationController = ReturnType<typeof createEditorPreparationController>
export type EditorPreparationHandle = ReturnType<EditorPreparationController['begin']>
