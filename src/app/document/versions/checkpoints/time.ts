import type { CheckpointMeta } from './store'

/** When a version was kept, as the person's language writes it. */
export function checkpointTime(
  checkpoint: Pick<CheckpointMeta, 'createdAt'>,
  locale: string
): string {
  return new Date(checkpoint.createdAt).toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short'
  })
}
