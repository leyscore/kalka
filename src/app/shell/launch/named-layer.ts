import { focusNodesByName } from '@/app/editor/selection/focus'
import { getActiveStore } from '@/app/tabs'

/**
 * Shows the layer a link names in the document in front. A search the person overtook by
 * switching pages counts as found: the layer is not missing, they moved on.
 */
export async function showNamedLayer(name: string): Promise<boolean> {
  const outcome = await focusNodesByName(getActiveStore(), name)
  return outcome !== 'missing'
}
