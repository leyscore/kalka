import { tv, type VariantProps } from 'tailwind-variants'

import { slotClasses, type ThemeUI } from '@/components/ui/styles'
import dialogTheme from '@/theme/dialog/index'

/** The dialog theme with its size and height still open. */
export const dialog = tv(dialogTheme)

export type DialogVariants = VariantProps<typeof dialog>

/**
 * Extra classes for a dialog's parts. The root, header, body and footer components all take the
 * same object, so a feature dialog passes one `ui` down and each part picks its own entry.
 */
export type DialogUI = ThemeUI<typeof dialogTheme>

/** Every part of a dialog of the given size and height, with the caller's classes merged. */
export function useDialogUI(ui?: DialogUI, variants?: DialogVariants) {
  return slotClasses(dialog(variants), ui)
}
