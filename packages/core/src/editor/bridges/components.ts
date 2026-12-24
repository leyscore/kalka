import type { createComponentActions } from '#core/editor/components'
import type { createPageActions } from '#core/editor/pages'
import type { createSelectionActions } from '#core/editor/selection'

import { boundTo } from './bound'

/**
 * The commands on components as the editor offers them: those that act on given layers take the
 * selected ones, and those that lead to a component turn to its page.
 */
export function createComponentBridge(
  components: ReturnType<typeof createComponentActions>,
  { getSelectedNode: one, getSelectedNodes: all }: ReturnType<typeof createSelectionActions>,
  { switchPage }: ReturnType<typeof createPageActions>
) {
  return {
    ...components,
    ...boundTo(all, components, [
      'createComponentFromSelection',
      'createMultipleComponents',
      'createComponentSetFromComponents',
      'createSlot',
      'resetInstanceChanges'
    ]),
    ...boundTo(one, components, [
      'detachInstance',
      'canPushInstanceChanges',
      'pushChangesToMainComponent',
      'canRestoreMainComponent',
      'restoreMainComponent'
    ]),
    focusComponent: (componentId: string) => components.focusComponent(componentId, switchPage),
    goToMainComponent: () => components.goToMainComponent(one(), switchPage)
  }
}
