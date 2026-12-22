import { tv } from 'tailwind-variants'

import { centered, column } from '@/theme/vocabulary'

/** A room tab until its document arrives, centered like the app's other empty states. */
export const roomScreen = tv({
  slots: {
    buttons: [centered, 'gap-2'],
    actions: [column, 'items-center gap-3'],
    others: 'mt-3 text-xs text-muted',
    hints: [
      column,
      'mx-auto w-fit list-disc gap-1 pl-4 text-left text-xs leading-relaxed text-muted'
    ],
    icon: 'size-5',
    description: 'mt-1.5 text-balance',
    title: 'text-sm font-semibold',
    root: 'absolute inset-0 z-20 flex overflow-y-auto bg-canvas'
  },
  variants: {
    working: { true: { icon: 'animate-spin motion-reduce:animate-none' } }
  }
})

/** A line of small links, under the room's screen and in the Share panel. */
export const roomLinks = tv({
  slots: {
    root: 'flex items-center gap-3 text-[11px] text-muted',
    link: 'text-primary underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none'
  },
  variants: {
    place: {
      screen: { root: 'flex-wrap justify-center' },
      panel: { root: 'shrink-0 whitespace-nowrap' }
    }
  }
})

/** The note across the top of the canvas after leaving a room. */
export const roomNotice = tv({
  slots: {
    root: 'absolute top-3 left-1/2 z-20 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-float-border bg-float px-3 py-2 shadow-(--float-shadow) backdrop-blur-[28px]',
    icon: 'size-4 shrink-0 text-muted',
    text: 'flex min-w-0 flex-col',
    title: 'text-xs font-medium text-surface',
    description: 'text-[11px] text-muted'
  }
})

/** How the room is doing, in one line: a dot, green while others are here, and the words. */
export const roomStatusLine = tv({
  slots: {
    root: 'group mb-3 flex items-start gap-2 text-xs leading-snug text-surface',
    dot: 'mt-1 size-2 shrink-0 rounded-full bg-muted group-data-[status=live]:bg-success group-data-[status=connecting]:animate-pulse group-data-[status=looking]:animate-pulse group-data-[status=receiving]:animate-pulse group-data-[status=unreachable]:bg-warning-text motion-reduce:animate-none'
  }
})
