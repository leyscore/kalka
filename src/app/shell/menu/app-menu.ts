import type { Component } from 'vue'
import { computed } from 'vue'
import { useRouter } from 'vue-router'

import {
  useEditorCommands,
  useI18n,
  type CommandPaletteGroup,
  type MenuActionNode,
  type MenuEntry
} from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { aiHidden, appPreferences } from '@/app/settings/preferences/store'
import { openAbout } from '@/app/shell/about'
import { editorWindowList, showEditorDocument } from '@/app/shell/editor-windows/list'
import { createEditorMenuActions, type MenuActions } from '@/app/shell/menu/actions'
import { appMenuChecked } from '@/app/shell/menu/checked'
import { WINDOW_LIST_MENU_ID } from '@/app/shell/menu/groups/window'
import type {
  AppMenuActionItem,
  AppMenuEntry,
  AppMenuPaletteMetadata,
  AppMenuTarget
} from '@/app/shell/menu/item'
import { openStorageWorkspace } from '@/app/shell/menu/navigation'
import { APP_MENU_ICONS, paletteItems } from '@/app/shell/menu/palette'
import { APP_MENU_SCHEMA } from '@/app/shell/menu/schema'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { getAppTheme } from '@/app/shell/theme'
import { openExternalLink } from '@/app/shell/ui'
import { docsURL, IS_TAURI } from '@/constants'

export interface AppMenuGroup {
  label: string
  paletteIcon?: Component
  items: MenuEntry[]
}

/** The targets the menu behind the logo shows; the rest are the native menu's. */
const SHOWN_TARGETS = new Set<AppMenuTarget>(
  IS_TAURI ? ['all', 'browser', 'desktop'] : ['all', 'browser']
)

function isShown({ target = 'all' }: { target?: AppMenuTarget }): boolean {
  return SHOWN_TARGETS.has(target)
}

/** Ticks that choose one of several: turning one off by hand would leave none chosen. */
function isChoice(id: string): boolean {
  return id.startsWith('theme-') || id.startsWith('color-profile-')
}

/**
 * The app's menus with their translated names and current state, for the menu behind the logo and
 * the command palette. The native menu bar has the same items (`useEditorMenu`).
 */
/** Asks a model to draw, so hidden with everything else of AI. */
const GENERATING = new Set(['generate-image', 'generate-svg'])

export function useAppMenu() {
  const store = useEditorStore()
  const router = useRouter()
  const editorCommands = useEditorCommands()
  const { menu: messages, locale, availableLocales, localeLabels, setLocale } = useI18n()

  const actions: MenuActions = {
    ...createEditorMenuActions(store),
    'open-storage-workspace': () => openStorageWorkspace(router),
    documentation: () => void openExternalLink(docsURL(locale.value)),
    'about-kalka': openAbout
  }

  function name({ message, label }: AppMenuActionItem): string {
    return message ? messages.value[message] : label
  }

  function paletteDisplay({ label, icon, ...rest }: AppMenuPaletteMetadata) {
    return {
      ...rest,
      label: label && messages.value[label],
      icon: icon && APP_MENU_ICONS[icon]
    }
  }

  function languages(): MenuEntry[] {
    return availableLocales.map((code) => ({
      label: localeLabels[code],
      checked: locale.value === code,
      onCheckedChange: (chosen) => {
        if (chosen) setLocale(code)
      }
    }))
  }

  /** Each editor window's documents, a separator between windows; choosing one shows it. */
  function windowDocuments(): MenuEntry[] {
    return editorWindowList.value.flatMap(({ label, front, documents }, index): MenuEntry[] => [
      ...(index > 0 ? [{ separator: true } as const] : []),
      ...documents.map((document) => ({
        label: document.name,
        checked: front && document.active,
        onCheckedChange: () => void showEditorDocument(label, document.id)
      }))
    ])
  }

  /** The pages the selection can move to; a document with one page has no such item. */
  function pagesToMoveTo(item: AppMenuActionItem): MenuEntry[] {
    const pages = editorCommands.otherPages.value
    if (pages.length === 0) return []
    const disabled = !editorCommands.commands['selection.moveToPage'].enabled.value
    const sub = pages.map((page) => ({
      label: page.name,
      disabled,
      action: () => editorCommands.moveSelectionToPage(page.id)
    }))
    return [{ label: name(item), disabled, sub }]
  }

  /** The tick of a check item and what turning it does; nothing for any other item. */
  function tick(item: AppMenuActionItem): Pick<MenuActionNode, 'checked' | 'onCheckedChange'> {
    if (!item.checkbox) return {}
    const checked = appMenuChecked(item.id, {
      state: store.state,
      theme: getAppTheme(),
      designIssuesOnCanvas: appPreferences.value.designCheck.showOnCanvas
    })
    return {
      checked,
      onCheckedChange: (value) => {
        if (value !== checked && (value || !isChoice(item.id))) actions[item.id]?.()
      }
    }
  }

  function commandEntry(item: AppMenuActionItem, command: MenuActionNode): MenuEntry {
    const { id, label, shortcut, action } = command
    return {
      id,
      label,
      shortcut,
      action,
      // Read when the item is shown, not when the menu is built: whether a command applies
      // can mean walking every selected layer, which a change of selection must not pay for.
      get disabled() {
        return command.disabled
      },
      menuId: item.id,
      palette: item.palette && paletteDisplay(item.palette),
      paletteShortcut: item.shortcut
    }
  }

  function noRoomToSplit(id: string): boolean {
    return id.startsWith('view-split-') && !store.canSplitPane.value
  }

  function entries(item: AppMenuEntry): MenuEntry[] {
    if (!isShown(item)) return []
    if (item.type === 'separator') return [{ separator: true }]
    if (GENERATING.has(item.id) && aiHidden.value) return []
    if (item.id === 'language') return [{ label: name(item), sub: languages() }]
    if (item.id === WINDOW_LIST_MENU_ID) return windowDocuments()
    if (item.id === 'selection.moveToPage') return pagesToMoveTo(item)
    const shortcut = appMenuShortcutLabel(item.id)
    if (item.command) return [commandEntry(item, editorCommands.menuItem(item.command, shortcut))]
    return [
      {
        menuId: item.id,
        label: name(item),
        shortcut,
        action: actions[item.id],
        disabled: noRoomToSplit(item.id),
        ...tick(item),
        sub: item.sub?.flatMap(entries),
        palette: item.palette && paletteDisplay(item.palette),
        paletteShortcut: item.shortcut
      }
    ]
  }

  function groupName(label: string): string {
    const names: Partial<Record<string, string>> = messages.value
    return names[label.toLowerCase()] ?? label
  }

  const topMenus = computed<AppMenuGroup[]>(() =>
    APP_MENU_SCHEMA.filter(isShown).map(({ label, paletteIcon, items }) => ({
      label: groupName(label),
      paletteIcon: paletteIcon && APP_MENU_ICONS[paletteIcon],
      items: items.flatMap(entries)
    }))
  )

  const commandGroups = computed<CommandPaletteGroup[]>(() =>
    topMenus.value.map(({ label, paletteIcon, items }) => ({
      id: label.toLowerCase(),
      label,
      items: paletteItems(items, paletteIcon)
    }))
  )

  return { topMenus, commandGroups }
}
