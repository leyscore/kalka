import { tv } from 'tailwind-variants'

import { motionStyles } from '@/theme/motion/styles'
import { floatingFit, floatingSurface } from '@/theme/overlay'
import { row } from '@/theme/vocabulary'

/** The list behind the room button on phones. */
export const presencePopover = tv({
  slots: {
    content: ['z-50 w-60 p-3', floatingSurface, floatingFit, motionStyles.floating],
    status: 'mb-2 text-xs text-surface',
    leave: 'mt-3 w-full',
    trigger: 'pr-1.5 pl-3',
    summary: [row, 'gap-2'],
    // Green in a live room, amber once it is out of reach, beating while it is on the way.
    dot: [
      'block size-2 shrink-0 rounded-full bg-muted motion-reduce:animate-none',
      'data-[status=connecting]:animate-pulse data-[status=looking]:animate-pulse data-[status=receiving]:animate-pulse',
      'data-[status=live]:bg-success data-[status=unreachable]:bg-warning-text'
    ]
  }
})
