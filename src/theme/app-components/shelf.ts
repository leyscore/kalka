import { tv } from 'tailwind-variants'

import { centered, clipped, column, fills, focusRing, row } from '../vocabulary'

/** The components of the person's own app, above those of the document. */
export const appShelf = tv({
  slots: {
    root: 'mb-3',
    /** Before an app is open: what this is, in the calm of an empty panel. */
    invite: [column, 'items-center px-4 pt-10 pb-8 text-center'],
    sample: [column, 'mb-5 items-center gap-2.5'],
    selected: 'relative p-1 ring-1 ring-component',
    button: [
      centered,
      'h-8 w-24 rounded-lg bg-component bg-linear-to-b from-white/15 to-transparent shadow-sm'
    ],
    buttonWord: 'h-1.5 w-10 rounded-full bg-white/90',
    handle:
      'absolute size-1.5 bg-panel ring-1 ring-component nth-2:-top-[3px] nth-2:-left-[3px] nth-3:-top-[3px] nth-3:-right-[3px] nth-4:-bottom-[3px] nth-4:-left-[3px] nth-5:-right-[3px] nth-5:-bottom-[3px]',
    sampleFile: 'font-mono text-3xs text-muted',
    title: 'text-xs font-medium text-balance text-surface',
    hint: 'mt-1.5 text-2xs leading-relaxed text-pretty text-muted',
    actions: [column, 'mt-4 items-center gap-1'],
    header: [row, 'mb-1.5 h-7 gap-1 px-1'],
    name: [clipped, fills, 'text-xs font-medium text-surface'],
    grid: 'grid grid-cols-2 gap-x-2 gap-y-3',
    waiting: 'aspect-4/3 rounded-lg bg-panel-field'
  }
})

export const appTile = tv({
  slots: {
    root: [
      column,
      focusRing,
      'group min-w-0 cursor-grab gap-1.5 rounded-lg text-center active:cursor-grabbing'
    ],
    stage: [
      centered,
      'aspect-4/3 w-full overflow-hidden rounded-lg bg-white p-2.5 ring-1 ring-black/6 transition-shadow duration-150 group-hover:shadow-md group-hover:ring-black/12 motion-reduce:transition-none'
    ],
    picture: 'max-h-full max-w-full object-contain',
    failed: 'size-4 text-neutral-400',
    name: [clipped, 'w-full px-1 text-2xs text-muted group-hover:text-surface']
  }
})
