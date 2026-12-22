import { DURATION_BUCKETS, type AttributesOf } from '../catalog'
import { recordDiagnostic } from '../record'

type Preparation = AttributesOf<'editor.preparation.finished'>

export function durationBucket(durationMs: number): Preparation['durationBucket'] {
  return DURATION_BUCKETS.find(({ belowMs }) => durationMs < belowMs)?.name ?? 'over-30s'
}

/** How opening a document, switching page or another such wait ended. */
export function recordPreparationOutcome({
  durationMs,
  ...ended
}: Omit<Preparation, 'durationBucket'> & { durationMs: number }): void {
  recordDiagnostic(
    'editor.preparation.finished',
    { ...ended, durationBucket: durationBucket(durationMs) },
    ended.outcome === 'failed' ? { level: 'error' } : {}
  )
}
