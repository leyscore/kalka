/**
 * A titled group of properties. A thin rule sets each apart: its name
 * in the text's own colour, then the fields. An empty section is its name and its add action.
 */
const panelSectionTheme = {
  slots: {
    root: 'group/section border-t border-hairline px-3.5 text-surface data-[disabled]:opacity-60',
    header: 'flex h-9 min-w-0 items-center gap-1.5',
    title:
      'min-w-0 flex-1 cursor-default truncate border-0 bg-transparent p-0 text-left text-xs font-semibold text-surface',
    actions:
      'flex h-7 w-[26px] shrink-0 items-center justify-end gap-0.5 [&_[data-slot=icon-button]]:size-6 [&_[data-slot=icon-button]]:rounded-md',
    body: 'min-w-0 pb-3.5 group-data-[empty]/section:pb-0 data-[state=closed]:hidden'
  }
}

export type PanelSectionTheme = typeof panelSectionTheme
export default panelSectionTheme
