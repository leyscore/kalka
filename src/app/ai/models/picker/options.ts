import type { ModelOption } from '@kalka/core/constants'

/** What the groups are called, and the mark on a model of the `latestModels`. */
export type ModelPickerLabels = Record<
  'recommendedModels' | 'latestModels' | 'allModels' | 'customModelGroup' | 'latest',
  string
>

/** How many of the newest models get a group of their own, above the full list. */
const LATEST_COUNT = 8

/** A provider's models as the picker lists them: recommended, newest, then all others. */
export function modelPickerOptions(
  models: readonly ModelOption[],
  recommendations: readonly ModelOption[],
  labels: ModelPickerLabels
) {
  const recommended = new Set(recommendations.map(({ id }) => id))
  let latestLeft = LATEST_COUNT
  return models.map(({ id, name, tag, releaseDate }) => {
    const option = { value: id, label: name, description: id }
    if (recommended.has(id)) return { ...option, meta: tag, group: labels.recommendedModels }
    // The catalog lists dated models newest first.
    if (!releaseDate || latestLeft === 0) return { ...option, meta: tag, group: labels.allModels }
    latestLeft -= 1
    return { ...option, meta: tag ?? labels.latest, group: labels.latestModels }
  })
}
