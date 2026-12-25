/**
 * A titled group of properties, set apart by room rather than by a rule. An empty section is its
 * name, in grey, and its add action; one thin rule parts the empty ones from what is filled in.
 */
const panelSectionTheme = {
  slots: {
    root: [
      'group/section px-3.5 pt-1 text-surface data-[disabled]:opacity-60',
      '[section:not([data-empty])+&]:data-empty:mt-1 [section:not([data-empty])+&]:data-empty:border-t [section:not([data-empty])+&]:data-empty:border-hairline [section:not([data-empty])+&]:data-empty:pt-1.5'
    ],
    header: 'flex h-9 min-w-0 items-center gap-1.5',
    title:
      'min-w-0 flex-1 cursor-default truncate border-0 bg-transparent p-0 text-left text-xs font-medium text-surface group-data-empty/section:text-muted',
    // The last icon, not its button, ends where the fields do.
    actions:
      '-mr-[5px] flex h-7 shrink-0 items-center justify-end gap-0.5 [&_[data-slot=icon-button]]:size-6 [&_[data-slot=icon-button]]:rounded-md',
    body: 'min-w-0 pb-3.5 group-data-[empty]/section:pb-0 data-[state=closed]:hidden'
  }
}

export type PanelSectionTheme = typeof panelSectionTheme
export default panelSectionTheme
