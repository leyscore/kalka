import { tv, type VariantProps } from 'tailwind-variants'

import { slotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/menu/menu'

/** The menu theme with its variants still open, for menus that pick a tone per row. */
export const menu = tv(theme)

export type MenuUI = ThemeUI<typeof theme>
type MenuVariants = VariantProps<typeof menu>

/** Every part of a default menu, with the caller's extra classes, resolved once at setup. */
export function useMenuUI(ui?: MenuUI) {
  return slotClasses(menu(), ui)
}

/** One row's classes in a given tone and alignment, for rows built outside a `useMenuUI` set. */
export function menuItem({ class: extra, ...variants }: MenuVariants & { class?: string } = {}) {
  return menu(variants).item({ class: extra })
}
