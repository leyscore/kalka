import type { EditorCommandId } from '#vue/editor/commands/types'
import type { useEditorCommands } from '#vue/editor/commands/use'
import { commandItems, menuSections, type CommandMenuItem } from '#vue/editor/menu-model/sections'
import type { MenuActionNode, MenuEntry } from '#vue/editor/menu-model/types'
import type { useSelectionState } from '#vue/editor/selection-state/use'

type EditorCommands = ReturnType<typeof useEditorCommands>

export interface CanvasMenuOptions {
  commandMenuItem: CommandMenuItem
  otherPages: EditorCommands['otherPages']['value']
  moveSelectionToPage: EditorCommands['moveSelectionToPage']
  selection: ReturnType<typeof useSelectionState>
  t: Record<'moveToPage' | 'arrange' | 'convert', string>
}

/** The commands for components, instances and icons that fit what is selected. */
function componentCommands({ commandMenuItem, selection }: CanvasMenuOptions): EditorCommandId[] {
  const ids: EditorCommandId[] = [
    selection.isComponent.value ? 'selection.createInstance' : 'selection.createComponent'
  ]
  if (selection.selectedCount.value > 1) ids.push('selection.createMultipleComponents')
  if (selection.canCreateSlot.value) ids.push('selection.createSlot')
  if (selection.canCreateComponentSet.value) ids.push('selection.createComponentSet')
  if (selection.isInstance.value) {
    // Once its main component is deleted, an instance has no main to go to, update or follow.
    const isOrphan = !commandMenuItem('selection.restoreMainComponent').disabled
    if (isOrphan) ids.push('selection.restoreMainComponent')
    else
      ids.push(
        'selection.goToMainComponent',
        'selection.pushChangesToMainComponent',
        'selection.resetAllChanges'
      )
    ids.push('selection.detachInstance')
  }
  if (selection.isIcon.value) ids.push('selection.detachIcon')
  return ids
}

/**
 * The submenus: stacking order and flips, conversions to paths, and the document's other pages.
 * They keep what is used less often out of the menu itself, and need a selection.
 */
function submenus({
  commandMenuItem,
  otherPages,
  moveSelectionToPage,
  selection,
  t
}: CanvasMenuOptions): MenuActionNode[] {
  if (!selection.hasSelection.value) return []
  const items = commandItems(commandMenuItem)
  const menus: MenuActionNode[] = [
    {
      label: t.arrange,
      testId: 'context-arrange',
      sub: menuSections([
        items(
          'selection.bringToFront',
          'selection.bringForward',
          'selection.sendBackward',
          'selection.sendToBack'
        ),
        items('selection.flipHorizontal', 'selection.flipVertical')
      ])
    },
    {
      label: t.convert,
      testId: 'context-convert',
      sub: items('selection.flatten', 'selection.outlineText', 'selection.outlineStroke')
    }
  ]
  if (otherPages.length > 0)
    menus.push({
      label: t.moveToPage,
      sub: otherPages.map(({ id, name }) => ({
        label: name,
        action: () => moveSelectionToPage(id)
      }))
    })
  return menus
}

/** The menu a right click on the canvas opens, for the layers that are selected. */
export function buildCanvasContextMenu(options: CanvasMenuOptions): MenuEntry[] {
  const { commandMenuItem, selection } = options
  const items = commandItems(commandMenuItem)
  return menuSections([
    items('selection.duplicate', 'selection.delete'),
    [
      ...items('selection.group', 'selection.frameSelection'),
      ...(selection.isGroup.value ? items('selection.ungroup') : []),
      ...items('selection.wrapInAutoLayout', 'selection.toggleMask')
    ],
    submenus(options),
    items(...componentCommands(options)),
    items('selection.toggleVisibility', 'selection.toggleLock')
  ])
}
