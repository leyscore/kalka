import { tv } from 'tailwind-variants'

import { clipped, column, row } from '../vocabulary'

/** The states of a layer: a row for each, which opens what the layer then looks like. */
export const pageStates = tv({
  slots: {
    list: [column, 'gap-0.5'],
    play: [
      row,
      'h-7 w-fit cursor-pointer gap-1.5 rounded-md border-0 bg-transparent p-0 text-xs text-surface outline-none hover:text-accent focus-visible:ring-1 focus-visible:ring-panel-focus'
    ],
    head: 'group flex h-7 min-w-0 items-center gap-1',
    toggle: [
      row,
      'h-full min-w-0 flex-1 cursor-pointer gap-1.5 rounded-md border-0 bg-transparent p-0 text-left text-xs text-surface outline-none focus-visible:ring-1 focus-visible:ring-panel-focus'
    ],
    chevron:
      'size-3 shrink-0 text-muted transition-transform duration-150 group-aria-expanded/toggle:rotate-90',
    name: clipped,
    body: [column, 'gap-1.5 pt-0.5 pb-2 pl-4.5'],
    value: 'grid min-h-7 grid-cols-[5.5rem_minmax(0,1fr)_1.5rem] items-center gap-1.5',
    label: [clipped, 'text-2xs text-muted'],
    remove: 'size-6 rounded-md text-muted',
    note: 'text-2xs leading-relaxed text-muted',
    add: [
      row,
      'h-7 w-fit cursor-pointer gap-1.5 rounded-md border-0 bg-transparent p-0 text-2xs text-muted outline-none hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus'
    ]
  }
})

/** The page in the state open in the panel, over its artboard. */
export const statePreview = tv({
  slots: {
    root: 'pointer-events-none absolute inset-0 overflow-hidden',
    cover: 'absolute',
    page: 'absolute origin-top-left',
    label:
      'absolute -translate-x-full rounded-md bg-accent px-1.5 text-2xs leading-5 font-medium whitespace-nowrap text-white'
  }
})
