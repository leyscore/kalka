import { commandItems, menuSections, type CommandMenuItem } from '#vue/editor/menu-model/sections'
import type { MenuEntry } from '#vue/editor/menu-model/types'

type AppMenuTitle = 'edit' | 'view' | 'object' | 'arrange'

/** The menu bar: the commands every app built on the editor offers, by menu. */
export function buildAppMenu(
  menuItem: CommandMenuItem,
  titles: Record<AppMenuTitle, string>
): { label: string; items: MenuEntry[] }[] {
  const items = commandItems(menuItem)
  return [
    {
      label: titles.edit,
      items: menuSections([
        items('edit.undo', 'edit.redo'),
        items('selection.duplicate', 'selection.delete'),
        items('selection.selectAll')
      ])
    },
    { label: titles.view, items: items('view.zoom100', 'view.zoomFit', 'view.zoomSelection') },
    {
      label: titles.object,
      items: menuSections([
        items('selection.group', 'selection.ungroup'),
        items(
          'selection.createComponent',
          'selection.createComponentSet',
          'selection.detachInstance',
          'selection.detachIcon'
        ),
        items('selection.bringToFront', 'selection.sendToBack')
      ])
    },
    { label: titles.arrange, items: items('selection.wrapInAutoLayout') }
  ]
}
