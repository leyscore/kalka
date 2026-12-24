import { useStore } from '@nanostores/vue'
import { computed } from 'vue'

import type { EditorCommandId } from '#vue/editor/commands/types'
import { useEditorCommands } from '#vue/editor/commands/use'
import { useEditor } from '#vue/editor/context'
import { buildCanvasContextMenu } from '#vue/editor/menu-model/canvas'
import { joinSections } from '#vue/editor/menu-model/sections'
import type { MenuEntry } from '#vue/editor/menu-model/types'
import { usePageTable } from '#vue/editor/page-elements/table-actions'
import { useSelectionState } from '#vue/editor/selection-state/use'
import { menuMessages, panelMessages } from '#vue/i18n'

export type { MenuActionNode, MenuEntry, MenuSeparatorNode } from '#vue/editor/menu-model/types'

/** A small menu bar for an app built on the SDK; Kalka's own comes from its menu schema. */
const APP_MENU: Record<
  'edit' | 'view' | 'object' | 'arrange',
  readonly (readonly EditorCommandId[])[]
> = {
  edit: [
    ['edit.undo', 'edit.redo'],
    ['selection.duplicate', 'selection.delete'],
    ['selection.selectAll']
  ],
  view: [['view.zoom100', 'view.zoomFit', 'view.zoomSelection']],
  object: [
    ['selection.group', 'selection.ungroup'],
    [
      'selection.createComponent',
      'selection.createComponentSet',
      'selection.detachInstance',
      'selection.detachIcon'
    ],
    ['selection.bringToFront', 'selection.sendToBack']
  ],
  arrange: [['selection.wrapInAutoLayout']]
}

/**
 * The editor's menus, ready to render: the app's menu bar, the canvas's context menu for the
 * selection, and whether the selection would be hidden or shown, locked or unlocked. Built on
 * {@link useEditorCommands}, which has the commands one by one.
 */
export function useMenuModel() {
  const editor = useEditor()
  const selection = useSelectionState()
  const { menuItem, otherPages, moveSelectionToPage } = useEditorCommands()
  const messages = useStore(menuMessages)
  const panels = useStore(panelMessages)
  const table = usePageTable()

  function appMenuGroup(name: keyof typeof APP_MENU): { label: string; items: MenuEntry[] } {
    const sections = APP_MENU[name].map((ids) => ids.map((id) => menuItem(id)))
    return { label: messages.value[name], items: joinSections(sections) }
  }

  return {
    appMenu: computed(() => [
      appMenuGroup('edit'),
      appMenuGroup('view'),
      appMenuGroup('object'),
      appMenuGroup('arrange')
    ]),
    canvasMenu: computed(() =>
      buildCanvasContextMenu({
        selection,
        commandMenuItem: menuItem,
        otherPages: otherPages.value,
        moveSelectionToPage,
        table: table.value,
        t: { ...messages.value, table: panels.value.table }
      })
    ),
    selectionLabelMenu: computed(() => {
      const node = editor.getSelectedNode()
      const { hide, show, unlock, lock } = messages.value
      return {
        visibility: node?.visible === false ? show : hide,
        lock: node?.locked ? unlock : lock
      }
    })
  }
}
