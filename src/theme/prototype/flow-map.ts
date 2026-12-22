import { tv } from 'tailwind-variants'

/** The flow map: columns of screen cards with arrows between them. */
export const flowMap = tv({
  slots: {
    body: 'flex flex-col gap-3',
    empty: 'text-xs text-muted',
    offer: 'flex items-center justify-between gap-3 rounded-lg bg-panel-field px-3 py-2',
    scroller: 'scrollbar-thin overflow-auto pb-2',
    columns: 'relative flex min-w-max gap-14 px-1 pt-1',
    column: 'relative flex flex-col gap-4',
    heading: 'text-[11px] font-medium text-muted',
    arrows: 'pointer-events-none absolute top-0 left-0 text-accent',
    card: 'group flex flex-col gap-2 rounded-xl border border-hairline bg-panel p-2 shadow-sm',
    title: 'flex h-6 items-center gap-1',
    start:
      'flex h-5 items-center gap-1 rounded bg-accent/15 px-1.5 text-[10px] font-medium text-primary',
    name: 'min-w-0 flex-1 truncate text-xs font-medium text-surface',
    preview: 'cursor-pointer rounded-md border-0 bg-transparent p-0',
    sizes: 'text-[10px] text-muted tabular-nums',
    links: 'm-0 flex list-none flex-col gap-1 p-0',
    link: 'flex items-center gap-1 text-[11px] text-label',
    words: 'min-w-0 truncate rounded bg-panel-field px-1.5 py-0.5',
    destination: 'min-w-0 flex-1 truncate',
    linkIcon: 'size-3 shrink-0 text-muted',
    /** The picture of a screen, cut to the top of tall ones. */
    picture: 'relative overflow-hidden rounded-md bg-panel-field',
    page: 'pointer-events-none absolute top-0 left-0 origin-top-left border-0'
  }
})
