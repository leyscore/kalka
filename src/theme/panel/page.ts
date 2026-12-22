import { tv } from 'tailwind-variants'

/**
 * What the left panels share, so each reads the same way: a title in the text's own color, grey
 * tabs under it, sections named in plain words, and what belongs together in one quiet card.
 */
export const panelPage = tv({
  slots: {
    root: 'flex min-h-0 flex-1 flex-col',
    header: 'flex min-h-10 shrink-0 items-center gap-2 px-4 pt-2',
    title: 'min-w-0 truncate text-xs font-semibold text-surface',
    actions: '-me-1 ms-auto flex shrink-0 items-center gap-1',
    intro: 'px-4 pb-3 text-xs leading-relaxed text-muted',
    scroll: 'scrollbar-thin min-h-0 flex-1 overflow-x-hidden overflow-y-auto pb-3',
    section: 'flex flex-col border-t border-hairline px-4 pt-3 pb-4',
    heading: 'flex min-h-6 items-center gap-1.5 pb-1 text-xs font-semibold text-surface',
    count: 'font-normal text-muted tabular-nums',
    card: 'flex flex-col divide-y divide-hairline rounded-lg border border-hairline bg-group',
    /** An action in words beside what it acts on. */
    action:
      'cursor-pointer rounded-sm border-0 bg-transparent p-0 text-xs text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent/50',
    empty: 'flex flex-col items-center gap-2 px-6 py-10 text-center text-xs text-muted'
  }
})

/** A panel's tabs: words, the open one on a grey chip. */
export const panelTabs = tv({
  slots: {
    list: 'flex shrink-0 flex-wrap gap-0.5 px-2.5 pb-2.5',
    tab: 'h-7 shrink-0 cursor-pointer rounded-md px-2 text-xs text-muted outline-none transition-colors duration-150 hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus aria-selected:bg-(--pill-active-bg) aria-selected:font-medium aria-selected:text-surface aria-selected:shadow-(--pill-active-shadow)',
    count: 'ms-1 text-muted tabular-nums'
  }
})
