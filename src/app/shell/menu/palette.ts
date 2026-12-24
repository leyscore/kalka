import type { Component } from 'vue'
import IconDownload from '~icons/hugeicons/download-01'
import IconEye from '~icons/hugeicons/eye'
import IconFile from '~icons/hugeicons/file-01'
import IconLayers from '~icons/hugeicons/layers-02'
import IconPencil from '~icons/hugeicons/pencil'
import IconType from '~icons/hugeicons/type'
import IconVariables from '~icons/hugeicons/variable'

import {
  formatShortcut,
  type CommandPaletteItem,
  type MenuActionNode,
  type MenuEntry
} from '@kalka/vue'

import type { AppMenuIcon } from '@/app/shell/menu/item'

export const APP_MENU_ICONS: Record<AppMenuIcon, Component> = {
  download: IconDownload,
  eye: IconEye,
  file: IconFile,
  layers: IconLayers,
  pencil: IconPencil,
  type: IconType,
  variables: IconVariables
}

const MODIFIERS = new Set(['MOD', 'CTRL', 'SHIFT', 'ALT'])

/** A menu token's keys, each on its own: modifiers as the platform names them, others as written. */
function paletteKeys(token: string): string[] {
  return token.split('+').map((key) => (MODIFIERS.has(key) ? (formatShortcut(key) ?? key) : key))
}

/** Running an item from the palette: what it does, or the turn of its tick. */
function selectAction({ action, checked, onCheckedChange }: MenuActionNode) {
  return action ?? (onCheckedChange && (() => onCheckedChange(!checked)))
}

/**
 * A menu's items as the command palette lists them, submenus laid flat. Items without a menu id,
 * such as the open windows and the pages to move to, are choices rather than commands and stay out.
 */
export function paletteItems(entries: readonly MenuEntry[], groupIcon?: Component) {
  return entries.flatMap((entry): CommandPaletteItem[] => {
    if (entry.separator) return []
    const { menuId, label, palette, paletteShortcut, sub = [] } = entry
    const inside = paletteItems(sub, groupIcon)
    if (!menuId) return inside
    return [
      {
        id: menuId,
        label: palette?.label ?? label,
        description: palette?.description,
        keywords: palette?.keywords,
        icon: palette?.icon ?? groupIcon,
        shortcut: paletteShortcut ? { keys: paletteKeys(paletteShortcut) } : undefined,
        get disabled() {
          return entry.disabled
        },
        onSelect: selectAction(entry)
      },
      ...inside
    ]
  })
}
