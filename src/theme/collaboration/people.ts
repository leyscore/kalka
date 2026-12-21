import { tv } from 'tailwind-variants'

/** A person's photo or pixel creature, wherever people are shown. */
export const personPicture = tv({
  base: 'shrink-0 rounded-full bg-panel-secondary object-cover [image-rendering:pixelated]',
  variants: {
    size: { sm: 'size-6', md: 'size-7' },
    /** In a stack, cut out of the picture it overlaps. */
    stacked: { true: 'border-2 border-panel' },
    /** Clicking it follows the person or opens your menu. */
    interactive: { true: 'cursor-pointer transition-all' },
    /** The person is followed now. */
    followed: { true: 'border-white ring-2 ring-white/40' }
  },
  defaultVariants: { size: 'sm' }
})

/** People overlapping in a row, each with how many agents they run, then how many more there are. */
export const peopleStack = tv({
  slots: {
    root: 'flex items-center -space-x-1.5',
    person: 'relative inline-flex shrink-0',
    agents:
      'absolute -right-1.5 -bottom-1 flex items-center gap-px rounded-full border border-panel bg-panel px-0.5 text-[10px] leading-none font-semibold',
    agentsIcon: 'size-2',
    rest: 'relative flex shrink-0 items-center justify-center rounded-full border-2 border-panel bg-hover text-[10px] font-semibold text-surface'
  },
  variants: {
    size: { sm: { rest: 'size-6' }, md: { rest: 'size-7' } },
    interactive: {
      true: {
        rest: 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-panel-focus'
      }
    }
  },
  defaultVariants: { size: 'sm' }
})

/** What opens from the people in the top bar, and your own live dot there. */
export const peopleControls = tv({
  slots: {
    trigger:
      'relative flex shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-panel-focus',
    live: 'absolute -top-0.5 -right-0.5 size-2 rounded-full border border-panel bg-[var(--color-success-bg)]',
    chevron: 'size-2',
    leave: 'mt-2 w-full'
  }
})
