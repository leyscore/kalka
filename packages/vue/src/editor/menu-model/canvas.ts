import type { EditorCommandId } from '#vue/editor/commands/types'
import type { useEditorCommands } from '#vue/editor/commands/use'
import type { MenuActionNode, MenuEntry, MenuSeparatorNode } from '#vue/editor/menu-model/types'
import type { useSelectionState } from '#vue/editor/selection-state/use'

type CommandMenuItem = ReturnType<typeof useEditorCommands>['menuItem']
type SelectionState = ReturnType<typeof useSelectionState>

type CanvasMenuCommand =
  | EditorCommandId
  | 'selection.componentAction'
  | 'selection.componentSetAction'
  | 'selection.instanceActions'
  | 'selection.iconActions'
  | 'selection.ungroupWhenGroup'
  | 'selection.moveToPageWhenAvailable'

/** A run of commands folded into one submenu, so the menu stays short. */
type CanvasMenuSubmenu = {
  sub: 'arrange' | 'convert'
  groups: readonly (readonly CanvasMenuCommand[])[]
}

type CanvasMenuGroup = readonly (CanvasMenuCommand | CanvasMenuSubmenu)[]

type CanvasMenuTranslations = {
  moveToPage: string
  arrange: string
  convert: string
}

export type CanvasMenuOptions = {
  commandMenuItem: CommandMenuItem
  otherPages: ReturnType<typeof useEditorCommands>['otherPages']['value']
  moveSelectionToPage: ReturnType<typeof useEditorCommands>['moveSelectionToPage']
  selection: SelectionState
  t: CanvasMenuTranslations
}

/**
 * Everyday actions stay in the menu itself; stacking order, flips and the shape conversions,
 * which are used less often, open from two submenus.
 */
const CANVAS_MENU_GROUPS = [
  ['selection.duplicate', 'selection.delete'],
  [
    'selection.group',
    'selection.frameSelection',
    'selection.ungroupWhenGroup',
    'selection.wrapInAutoLayout',
    'selection.toggleMask'
  ],
  [
    {
      sub: 'arrange',
      groups: [
        [
          'selection.bringToFront',
          'selection.bringForward',
          'selection.sendBackward',
          'selection.sendToBack'
        ],
        ['selection.flipHorizontal', 'selection.flipVertical']
      ]
    },
    {
      sub: 'convert',
      groups: [['selection.flatten', 'selection.outlineText', 'selection.outlineStroke']]
    },
    'selection.moveToPageWhenAvailable'
  ],
  [
    'selection.componentAction',
    'selection.componentSetAction',
    'selection.instanceActions',
    'selection.iconActions'
  ],
  ['selection.toggleVisibility', 'selection.toggleLock']
] satisfies readonly CanvasMenuGroup[]

const SUBMENU_TEST_IDS = { arrange: 'context-arrange', convert: 'context-convert' } as const

function separator(): MenuSeparatorNode {
  return { separator: true }
}

function moveToPageItem({ otherPages, moveSelectionToPage, selection, t }: CanvasMenuOptions) {
  if (!selection.hasSelection.value || otherPages.length === 0) return []
  const sub = otherPages.map((page) => ({
    label: page.name,
    action: () => moveSelectionToPage(page.id)
  }))
  return [{ label: t.moveToPage, sub } satisfies MenuActionNode]
}

function componentItems({ commandMenuItem, selection }: CanvasMenuOptions): MenuEntry[] {
  return [
    selection.isComponent.value
      ? commandMenuItem('selection.createInstance')
      : commandMenuItem('selection.createComponent'),
    ...(selection.selectedCount.value >= 2
      ? [commandMenuItem('selection.createMultipleComponents')]
      : []),
    ...(selection.canCreateSlot.value ? [commandMenuItem('selection.createSlot')] : [])
  ]
}

function componentSetItems({ commandMenuItem, selection }: CanvasMenuOptions): MenuEntry[] {
  return selection.canCreateComponentSet.value
    ? [commandMenuItem('selection.createComponentSet')]
    : []
}

function instanceItems({ commandMenuItem, selection }: CanvasMenuOptions): MenuEntry[] {
  if (!selection.isInstance.value) return []
  // An instance whose main component was deleted can only bring it back.
  if (commandMenuItem('selection.restoreMainComponent').disabled !== true)
    return [
      commandMenuItem('selection.restoreMainComponent'),
      commandMenuItem('selection.detachInstance')
    ]
  return [
    commandMenuItem('selection.goToMainComponent'),
    commandMenuItem('selection.pushChangesToMainComponent'),
    commandMenuItem('selection.resetAllChanges'),
    commandMenuItem('selection.detachInstance')
  ]
}

function iconItems({ commandMenuItem, selection }: CanvasMenuOptions): MenuEntry[] {
  return selection.isIcon.value ? [commandMenuItem('selection.detachIcon')] : []
}

function conditionalCommand(command: CanvasMenuCommand, options: CanvasMenuOptions): MenuEntry[] {
  switch (command) {
    case 'selection.moveToPageWhenAvailable':
      return moveToPageItem(options)
    case 'selection.componentAction':
      return componentItems(options)
    case 'selection.componentSetAction':
      return componentSetItems(options)
    case 'selection.instanceActions':
      return instanceItems(options)
    case 'selection.iconActions':
      return iconItems(options)
    case 'selection.ungroupWhenGroup':
      return options.selection.isGroup.value ? [options.commandMenuItem('selection.ungroup')] : []
    default:
      return [options.commandMenuItem(command)]
  }
}

function joinGroups(groups: MenuEntry[][]): MenuEntry[] {
  const entries: MenuEntry[] = []
  for (const group of groups) {
    if (group.length === 0) continue
    if (entries.length > 0) entries.push(separator())
    entries.push(...group)
  }
  return entries
}

function submenu(item: CanvasMenuSubmenu, options: CanvasMenuOptions): MenuEntry[] {
  const sub = joinGroups(
    item.groups.map((group) => group.flatMap((command) => conditionalCommand(command, options)))
  )
  if (!options.selection.hasSelection.value || sub.length === 0) return []
  return [{ label: options.t[item.sub], testId: SUBMENU_TEST_IDS[item.sub], sub }]
}

export function buildCanvasContextMenu(options: CanvasMenuOptions): MenuEntry[] {
  const entries: MenuEntry[] = []
  for (const group of CANVAS_MENU_GROUPS) {
    const groupEntries = group.flatMap((command) =>
      typeof command === 'string' ? conditionalCommand(command, options) : submenu(command, options)
    )
    if (groupEntries.length === 0) continue
    if (entries.length > 0) entries.push(separator())
    entries.push(...groupEntries)
  }
  return entries
}
