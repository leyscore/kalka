import { motionStyles } from '@/theme/motion/styles'

/**
 * The surface of everything that floats above the editor: popovers, menus, lists, pickers,
 * and cards. Frosted glass, like the app's panels but denser so text over the canvas stays
 * legible. The ring, unlike a border, outlines it in both themes without changing its size.
 */
export const floatingSurface =
  'rounded-xl bg-float text-surface shadow-[0_0_0_1px_var(--color-float-border),var(--float-shadow)] backdrop-blur-[28px] backdrop-saturate-150'

/**
 * A floating list or card is never taller than the room the window leaves it; the rest scrolls.
 * A popup with its own height limit takes the smaller of the two:
 * `max-h-[min(18rem,var(--reka-popper-available-height))]`.
 */
export const floatingFit =
  'scrollbar-thin max-h-(--reka-popper-available-height) overflow-x-hidden overflow-y-auto'

/** A one-line tooltip: the same glass and edge on a compact shape. */
export const tooltipSurface =
  'rounded-md bg-float text-surface shadow-[0_0_0_1px_var(--color-float-border),0_6px_16px_-6px_rgb(0_0_0/0.26)] backdrop-blur-xl'

/**
 * A popover's panel. The parts other than `content` start empty: they exist so a popover with a
 * header or footer can style them through the same `ui` overrides.
 */
export const popoverTheme = {
  slots: {
    content: ['z-[100]', floatingSurface, floatingFit, motionStyles.floating],
    header: '',
    body: '',
    footer: ''
  }
}

/** A tooltip's bubble, positioned by `Tip`. */
export const tooltipTheme = {
  base: ['pointer-events-none fixed z-50 px-2 py-1 text-2xs', tooltipSurface, motionStyles.popup]
}
