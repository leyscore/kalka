import type { createComponentActions } from '#core/editor/components'
import type { InstanceOverrideGroup } from '#core/editor/components/overrides'
import type { createPageActions } from '#core/editor/pages'
import type { createSelectionActions } from '#core/editor/selection'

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

    createComponentFromSelection: () => components.createComponentFromSelection(all()),
    createMultipleComponents: () => components.createMultipleComponents(all()),
    createComponentSetFromComponents: () => components.createComponentSetFromComponents(all()),
    createSlot: () => components.createSlot(all()),

    detachInstance: () => components.detachInstance(one()),
    resetInstanceChanges: (group?: InstanceOverrideGroup) =>
      components.resetInstanceChanges(all(), group),
    canPushInstanceChanges: () => components.canPushInstanceChanges(one()),
    pushChangesToMainComponent: () => components.pushChangesToMainComponent(one()),
    canRestoreMainComponent: () => components.canRestoreMainComponent(one()),
    restoreMainComponent: () => components.restoreMainComponent(one()),

    focusComponent: (componentId: string) => components.focusComponent(componentId, switchPage),
    goToMainComponent: () => components.goToMainComponent(one(), switchPage)
  }
}
