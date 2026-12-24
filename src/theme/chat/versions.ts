import { tv } from 'tailwind-variants'

import { floatingFit, floatingSurface } from '@/theme/overlay'

/** The bar under versions on the canvas. */
export const versionBarTheme = tv({
  slots: {
    layer: 'pointer-events-none absolute inset-0 overflow-hidden',
    bar: [
      floatingSurface,
      'pointer-events-auto absolute flex -translate-x-1/2 translate-y-4 items-center gap-1 rounded-full p-1 text-xs animate-in fade-in-0 slide-in-from-top-1'
    ],
    status: 'flex items-center gap-2 px-2.5 py-1 text-muted',
    lead: 'pr-1 pl-2.5 whitespace-nowrap text-muted',
    /** A version pointed at from its "Keep" button. */
    outline:
      'pointer-events-none absolute rounded-[2px] ring-2 ring-primary animate-in fade-in-0 duration-100',
    secondary: 'ring-1 ring-hairline ring-inset',
    spinner: 'size-3.5 animate-spin',
    button:
      'flex h-7 items-center gap-1.5 rounded-full px-3 whitespace-nowrap outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-40',
    keep: 'bg-hover font-medium hover:bg-primary hover:text-white',
    letter: 'font-semibold',
    separator: 'mx-0.5 h-4 w-px bg-hairline',
    close:
      'grid size-7 place-items-center rounded-full text-muted outline-none hover:bg-hover hover:text-surface',
    closeIcon: 'size-3.5',
    mix: [floatingSurface, floatingFit, 'z-50 flex w-72 flex-col gap-3 p-3'],
    mixTitle: 'text-xs font-medium text-surface',
    mixLabel: 'text-2xs text-muted',
    mixChips: 'flex flex-wrap gap-1.5',
    mixChip:
      'rounded-full px-2.5 py-1 text-2xs text-muted ring-1 ring-hairline outline-none hover:text-surface data-[state=on]:bg-primary/12 data-[state=on]:text-primary data-[state=on]:ring-primary/40',
    mixField:
      'min-h-16 w-full resize-none rounded-md bg-group px-2.5 py-2 text-xs text-surface outline-none placeholder:text-muted focus-visible:ring-1 focus-visible:ring-primary',
    mixSend:
      'self-end rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-white outline-none hover:bg-primary/90 disabled:opacity-40'
  }
})
