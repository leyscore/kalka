import { tv } from 'tailwind-variants'

/**
 * The agents over the full-screen canvas: a row of their creatures, each in its color with a dot
 * for what it is up to, then who waits on the person and a way to add one.
 */
export const agentFacesTheme = tv({
  slots: {
    root: 'flex h-full items-center gap-1 px-1.5',
    face: 'relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg transition-colors outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus aria-pressed:bg-surface/10',
    creature: 'size-6 motion-safe:data-[state=working]:animate-creature-bob',
    dot: [
      'absolute top-0.5 right-0.5 size-2 rounded-full ring-2 ring-panel',
      'data-[state=ready]:hidden data-[state=review]:bg-accent data-[state=stopped]:bg-error data-[state=waiting]:bg-accent data-[state=working]:bg-success'
    ],
    waiting:
      'ml-1 max-w-44 cursor-pointer truncate rounded-md px-1.5 py-1 text-xs font-medium text-link outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus @max-[70rem]/islands:hidden',
    add: 'size-8 rounded-lg text-label',
    addIcon: 'size-4'
  }
})
