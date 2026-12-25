import type { DesignElement } from '#dom-css/types'

/**
 * Whether a breakpoint or a state changes the style of an element, so that what its own style says
 * is not all there is to it.
 */
export const isRestyled = (element: DesignElement | undefined): boolean =>
  Boolean(element?.mediaStyles?.length) || Boolean(element?.stateStyles?.length)
