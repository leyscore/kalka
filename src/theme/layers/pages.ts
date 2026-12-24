import { tv } from 'tailwind-variants'

/** The list of pages above the layers. A pill slides behind the current page. */
export const pageList = tv({
  slots: {
    panel: 'flex min-h-0 flex-1 flex-col',
    header: 'flex shrink-0 items-center justify-between pt-2 pr-2.5 pb-1 pl-4',
    title: 'text-xs font-semibold text-surface',
    addIcon: 'size-3.5',
    frame: 'min-h-0 flex-1 overflow-hidden',
    viewport: [
      'flex h-full flex-col gap-px px-2 pb-3',
      'scrollbar-thin overflow-x-hidden overflow-y-auto'
    ]
  }
})

/** A page in the list: its button, the line it draws, or the field that renames it. */
export const pageRow = tv({
  slots: {
    root: 'relative cursor-grab active:cursor-grabbing data-dragging:opacity-60',
    button: [
      'flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-xs',
      'outline-none focus-visible:ring-1 focus-visible:ring-panel-focus',
      'text-subtle not-aria-[current=page]:transition-colors not-aria-[current=page]:duration-150 not-aria-[current=page]:hover:bg-(--pill-hover-bg) hover:text-surface',
      'aria-[current=page]:font-semibold aria-[current=page]:text-surface'
    ],
    name: 'min-w-0 flex-1 truncate',
    /** Who works on the page, and how many design issues it has. */
    badges: 'flex shrink-0 items-center gap-1.5',
    divider: 'my-1 flex cursor-pointer items-center px-2',
    line: 'h-px flex-1 bg-hairline',
    renaming: 'flex h-7 w-full items-center gap-2 rounded-md px-2',
    field:
      'min-w-0 flex-1 rounded border border-accent bg-input px-1 py-0 text-xs text-surface outline-none',
    drop: [
      'pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-accent',
      'data-[side=before]:top-0 data-[side=after]:bottom-0'
    ]
  }
})
