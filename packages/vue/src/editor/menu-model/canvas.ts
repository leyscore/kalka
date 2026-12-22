import type { EditorCommandId, EditorCommandMenuItem } from '#vue/editor/commands/types'
import { joinSections } from '#vue/editor/menu-model/sections'
import type { MenuEntry } from '#vue/editor/menu-model/types'
import type { useSelectionState } from '#vue/editor/selection-state/use'

export interface CanvasMenuOptions {
  selection: ReturnType<typeof useSelectionState>
  commandMenuItem: (id: EditorCommandId) => EditorCommandMenuItem
  /** The document's pages but the one shown, which the selection can move to. */
  otherPages: readonly { id: string; name: string }[]
  moveSelectionToPage: (pageId: string) => void
  t: Record<'moveToPage' | 'arrange' | 'convert', string>
}

/** Commands that wait in a submenu, being used less, so the menu itself stays short. */
const ARRANGE_SECTIONS: readonly (readonly EditorCommandId[])[] = [
  [
    'selection.bringToFront',
    'selection.bringForward',
    'selection.sendBackward',
    'selection.sendToBack'
  ],
  ['selection.flipHorizontal', 'selection.flipVertical']
]
const CONVERT_SECTIONS: readonly (readonly EditorCommandId[])[] = [
  ['selection.flatten', 'selection.outlineText', 'selection.outlineStroke']
]

/** What an instance offers; one whose main component was deleted can only bring it back. */
function instanceCommands(mainIsMissing: boolean): EditorCommandId[] {
  return mainIsMissing
    ? ['selection.restoreMainComponent', 'selection.detachInstance']
    : [
        'selection.goToMainComponent',
        'selection.pushChangesToMainComponent',
        'selection.resetAllChanges',
        'selection.detachInstance'
      ]
}

/** The component commands that apply to what is selected. */
function componentCommands({ selection, commandMenuItem }: CanvasMenuOptions): EditorCommandId[] {
  const commands: EditorCommandId[] = [
    selection.isComponent.value ? 'selection.createInstance' : 'selection.createComponent'
  ]
  if (selection.selectedCount.value > 1) commands.push('selection.createMultipleComponents')
  if (selection.canCreateSlot.value) commands.push('selection.createSlot')
  if (selection.canCreateComponentSet.value) commands.push('selection.createComponentSet')
  if (selection.isInstance.value) {
    const restore = commandMenuItem('selection.restoreMainComponent')
    commands.push(...instanceCommands(restore.disabled !== true))
  }
  if (selection.isIcon.value) commands.push('selection.detachIcon')
  return commands
}

/** The canvas's context menu for the selection, everyday actions first. */
export function buildCanvasContextMenu(options: CanvasMenuOptions): MenuEntry[] {
  const { selection, commandMenuItem, otherPages, moveSelectionToPage, t } = options
  const items = (ids: readonly EditorCommandId[]): MenuEntry[] =>
    ids.map((id) => commandMenuItem(id))

  const submenus: MenuEntry[] = []
  if (selection.hasSelection.value) {
    submenus.push(
      {
        label: t.arrange,
        testId: 'context-arrange',
        sub: joinSections(ARRANGE_SECTIONS.map(items))
      },
      {
        label: t.convert,
        testId: 'context-convert',
        sub: joinSections(CONVERT_SECTIONS.map(items))
      }
    )
    if (otherPages.length > 0)
      submenus.push({
        label: t.moveToPage,
        sub: otherPages.map(({ id, name }) => ({
          label: name,
          action: () => moveSelectionToPage(id)
        }))
      })
  }

  return joinSections([
    items(['selection.duplicate', 'selection.delete']),
    items([
      'selection.group',
      'selection.frameSelection',
      ...(selection.isGroup.value ? (['selection.ungroup'] as const) : []),
      'selection.wrapInAutoLayout',
      'selection.toggleMask'
    ]),
    submenus,
    items(componentCommands(options)),
    items(['selection.toggleVisibility', 'selection.toggleLock'])
  ])
}
