import { tv } from 'tailwind-variants'

/** The comments panel: who said what, and under it what can be done about it. */
export const commentsPanel = tv({
  slots: {
    list: 'flex flex-col divide-y divide-hairline px-4',
    row: 'relative py-3',
    /** The whole row opens the thread; its actions sit above this. */
    open: 'flex w-full cursor-pointer flex-col gap-1 rounded-md text-left outline-none after:absolute after:inset-x-[-8px] after:inset-y-1 after:rounded-lg hover:after:bg-hover focus-visible:after:ring-1 focus-visible:after:ring-panel-focus data-open:after:bg-hover',
    head: 'flex min-w-0 items-center gap-1.5 text-xs',
    creature: 'size-4',
    name: 'min-w-0 truncate font-semibold text-surface',
    label:
      'shrink-0 rounded bg-hover px-1.5 text-[10px] leading-4 font-medium text-surface data-[tone=unread]:bg-error data-[tone=unread]:text-white',
    time: 'ms-auto shrink-0 ps-2 text-[11px] text-muted',
    text: 'line-clamp-3 text-xs leading-relaxed text-surface',
    note: 'text-[11px] text-muted',
    actions:
      'pointer-events-none relative z-10 mt-1.5 flex min-h-6 pe-6 flex-wrap items-center gap-x-3 gap-y-1 *:pointer-events-auto',
    resolve: 'absolute -end-1 bottom-0 text-muted',
    dot: 'size-1.5 shrink-0 rounded-full bg-error',
    /** What an agent is doing or did: its creature, the words, and where it stands. */
    task: 'flex w-full items-start gap-2 rounded-md py-1.5 text-left text-xs text-surface outline-none focus-visible:ring-1 focus-visible:ring-panel-focus enabled:cursor-pointer enabled:hover:text-link',
    taskText: 'line-clamp-2 min-w-0 flex-1',
    taskState: 'shrink-0 text-[11px] text-muted data-running:text-link',
    filters: 'flex flex-wrap gap-1 pb-2',
    filter:
      'h-6 cursor-pointer rounded-md px-2 text-[11px] text-muted outline-none hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus aria-checked:bg-(--pill-active-bg) aria-checked:text-surface'
  }
})
