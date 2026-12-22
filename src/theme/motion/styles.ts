export const motionStyles = {
  overlay:
    'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-150 data-[state=open]:ease-out data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-150 data-[state=closed]:ease-in motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none',
  popup: 'animate-in fade-in zoom-in-95 motion-reduce:animate-none',
  /**
   * Popovers, menus, selects, and pickers open from their trigger with a short spring, coming into
   * focus as a blur clears, and close at once: a fading-out modal menu would still block the
   * canvas and shortcuts until it unmounts.
   */
  floating: 'animate-float-in motion-reduce:animate-none',
  spinner: 'animate-spin motion-reduce:animate-none',
  pulse: 'animate-pulse motion-reduce:animate-none'
} as const

/** Vue's transition classes for a view that comes from `hidden` and goes back to it. */
function comingFrom(hidden: string, movement: string) {
  return {
    enterFromClass: hidden,
    leaveToClass: hidden,
    enterActiveClass: `${movement} ease-out`,
    leaveActiveClass: `${movement} ease-in`
  }
}

/** One view replacing another in place, such as an inspector switching to another item. */
export const swapTransition = comingFrom(
  'opacity-0',
  'transition-opacity duration-150 motion-reduce:transition-none'
)

/** A layer appearing over a surface and lifting off it, such as where files would drop. */
export const veilTransition = comingFrom('opacity-0', 'transition-opacity duration-150')

/** A detail view sliding in over its list and back out the way it came. */
export const drillInTransition = comingFrom(
  'translate-x-3 opacity-0 motion-reduce:translate-x-0',
  'transition-[opacity,translate] duration-150 motion-reduce:transition-none'
)

export const feedbackTransition = {
  enterActiveClass: 'animate-in fade-in duration-150 motion-reduce:animate-none',
  leaveActiveClass: 'animate-out fade-out duration-150 motion-reduce:animate-none'
} as const
