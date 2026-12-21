/** Narrower than 40rem, the panel shows one thing at a time: the list, or a detail over it. */
export const TOKENS_COMPACT_BELOW = 640

/** From 56rem there is room for collections and groups in a sidebar of their own. */
export const TOKENS_SIDEBAR_FROM = 896

/** The frame of the variables: its toolbars, the sidebar and the stylesheet under the list. */
export default {
  slots: {
    root: ['@container/tokens', 'flex min-h-0 flex-1 flex-col'],
    toolbar: ['flex shrink-0 items-center gap-1', 'border-b border-border px-3 py-1.5'],
    /** The two rows of controls above the list when the panel is compact. */
    compactBar: 'flex shrink-0 flex-col gap-2 border-b border-border p-3',
    body: 'flex min-h-0 flex-1 overflow-hidden',
    stylesheet: 'flex shrink-0 flex-col',
    stylesheetBar: 'flex items-center gap-2 px-4 py-1.5',
    heading: 'text-[11px] font-semibold text-muted'
  },
  variants: {
    /** `full` is a detail behind the back button, which then has the whole panel. */
    layout: {
      side: { stylesheet: 'h-56 border-t border-border' },
      full: { stylesheet: 'min-h-0 flex-1' }
    }
  },
  defaultVariants: { layout: 'side' as const }
}

/** Collections, then the groups of the active one, indented by `--depth`. */
export const tokensSidebar = {
  slots: {
    root: ['flex w-52 shrink-0 flex-col gap-4 p-2', 'overflow-y-auto border-r border-border'],
    section: 'flex flex-col gap-0.5',
    heading: [
      'mb-1 flex items-center justify-between px-2',
      'text-[11px] font-semibold text-muted'
    ],
    item: [
      'flex cursor-pointer items-center gap-2 rounded text-left text-xs text-surface',
      'py-1 pr-2 pl-[calc(0.5rem+var(--depth,0)*0.75rem)]',
      'hover:bg-hover data-[active]:bg-hover data-[active]:font-medium'
    ],
    count: 'ml-auto text-[11px] text-muted tabular-nums'
  }
}
