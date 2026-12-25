import { tv } from 'tailwind-variants'

import { CHECKERBOARD_BACKGROUND } from '@/theme/paint/checkerboard'

/** The window to paint on an image: the image on one side, what to do with it on the other. */
export const retouchTheme = tv({
  slots: {
    body: 'flex flex-col gap-5 md:flex-row',
    stage: 'flex min-w-0 flex-1 items-center justify-center',
    board: [
      'relative max-w-full cursor-none touch-none overflow-hidden rounded-lg select-none',
      CHECKERBOARD_BACKGROUND
    ],
    image: 'pointer-events-none block size-full',
    paint: 'pointer-events-none absolute inset-0 size-full opacity-55',
    brush:
      'pointer-events-none absolute -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.5)]',
    side: 'flex w-full shrink-0 flex-col gap-5 md:w-72',
    group: 'flex flex-col gap-2',
    label: 'text-xs font-medium text-surface',
    hint: 'text-xs text-muted',
    row: 'flex items-center gap-2',
    slider: 'relative flex h-4 min-w-0 flex-1 touch-none items-center select-none',
    track: 'relative h-1 grow rounded-full bg-hover',
    range: 'absolute inset-y-0 rounded-full bg-accent',
    thumb:
      'block size-3.5 cursor-grab rounded-full border border-border bg-white shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-panel-focus active:cursor-grabbing',
    value: 'w-8 shrink-0 text-right text-xs text-muted tabular-nums'
  }
})
