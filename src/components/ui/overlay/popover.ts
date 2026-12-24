import { tv } from 'tailwind-variants'

import { slotClasses, type ThemeUI } from '@/components/ui/styles'
import { popoverTheme } from '@/theme/overlay'

const popover = tv(popoverTheme)

/** The parts of a popover's panel with the caller's classes, typically its width and padding. */
export function usePopoverUI(ui?: ThemeUI<typeof popoverTheme>) {
  return slotClasses(popover(), ui)
}
