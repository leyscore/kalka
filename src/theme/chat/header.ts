import { tv } from 'tailwind-variants'

/** The top of the chat: whose conversation it is, what they are doing, and what to do with it. */
export const chatHeaderTheme = tv({
  slots: {
    root: 'shrink-0 border-b border-hairline',
    bar: 'flex min-w-0 items-center gap-1 py-2 pr-2 pl-3',
    tile: 'mr-1 grid size-8 shrink-0 place-items-center rounded-lg bg-hover',
    creature: 'size-5 motion-safe:data-[state=working]:animate-creature-bob',
    words: 'flex min-w-0 flex-1 flex-col items-start',
    open: '-ml-1.5 flex max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-left outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus disabled:opacity-50',
    title: 'min-w-0 truncate text-sm font-semibold text-surface',
    openIcon: 'size-3 shrink-0 text-muted',
    status: 'flex max-w-full min-w-0 items-center gap-1.5 text-xs text-muted',
    dot: 'size-1.5 shrink-0 rounded-full bg-success data-[state=offline]:bg-muted data-[state=stopped]:bg-error data-[state=waiting]:bg-link data-[state=working]:bg-warning-action',
    statusText: 'truncate',
    icon: 'size-4 shrink-0',
    renameForm: 'space-y-2 border-t border-hairline p-2',
    renameActions: 'flex justify-end gap-1'
  }
})

/** The other agents at work, folded into one chip, whose list names each and goes to it. */
export const otherAgentsTheme = tv({
  slots: {
    chip: 'flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-hover px-2 text-2xs font-medium text-surface tabular-nums outline-none hover:bg-surface/10 focus-visible:ring-1 focus-visible:ring-panel-focus',
    dots: 'flex items-center gap-0.5',
    dot: 'size-1.5 rounded-full',
    list: 'z-50 flex w-72 flex-col gap-0.5 p-1',
    row: 'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-hover focus-visible:bg-hover focus-visible:outline-none',
    tile: 'grid size-5 shrink-0 place-items-center rounded-md',
    creature: 'size-3.5 text-white',
    name: 'shrink-0 font-medium text-surface',
    note: 'min-w-0 flex-1 truncate text-muted',
    show: 'size-3.5 shrink-0 text-muted'
  }
})

/** A one-line field of the chat's header: the search and the new name. */
export const chatHeaderField =
  'w-full rounded-md border border-transparent bg-panel-field px-2.5 py-1.5 text-xs outline-none placeholder:text-muted tab-focus:border-panel-focus'
