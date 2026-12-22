import { useStore } from '@nanostores/vue'
import { computed } from 'vue'

import { useEditorCommands } from '#vue/editor/commands/use'
import { buildAppMenu } from '#vue/editor/menu-model/app'
import { buildCanvasContextMenu } from '#vue/editor/menu-model/canvas'
import { useSelectionState } from '#vue/editor/selection-state/use'
import { menuMessages } from '#vue/i18n'

export type { MenuActionNode, MenuEntry, MenuSeparatorNode } from '#vue/editor/menu-model/types'

/**
 * The editor's menus, ready to render: the menu bar, the canvas's context menu, and the names of
 * the two commands that depend on the layer, such as Hide or Show.
 */
export function useMenuModel() {
  const { menuItem, otherPages, moveSelectionToPage } = useEditorCommands()
  const selection = useSelectionState()
  const messages = useStore(menuMessages)

  return {
    appMenu: computed(() => buildAppMenu(menuItem, messages.value)),
    canvasMenu: computed(() =>
      buildCanvasContextMenu({
        commandMenuItem: menuItem,
        otherPages: otherPages.value,
        moveSelectionToPage,
        selection,
        t: messages.value
      })
    ),
    selectionLabelMenu: computed(() => {
      const layer = selection.editor.getSelectedNode()
      const { hide, show, lock, unlock } = messages.value
      return {
        visibility: layer?.visible === false ? show : hide,
        lock: layer?.locked ? unlock : lock
      }
    })
  }
}
