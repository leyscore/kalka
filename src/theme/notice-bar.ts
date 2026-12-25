import { tv } from 'tailwind-variants'

import { floatingSurface } from '@/theme/overlay'

/** What the canvas says of itself for a while, in a bar at its top. */
export const canvasNotice = tv({
  slots: {
    layer:
      'pointer-events-none absolute inset-x-0 top-14 z-20 flex flex-col items-center gap-2 px-4',
    bar: [
      floatingSurface,
      'pointer-events-auto flex max-w-full items-center gap-2 rounded-full py-1 pr-1 pl-3 text-xs'
    ],
    icon: 'size-3.5 shrink-0 text-muted',
    words: 'min-w-0 truncate'
  }
})
