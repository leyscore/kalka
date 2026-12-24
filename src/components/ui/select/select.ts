import { tv } from 'tailwind-variants'

import { slotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/select/select'

const select = tv(theme)

export type SelectUI = ThemeUI<typeof theme> & {
  contentVariants?: { padding?: keyof (typeof theme)['variants']['padding'] }
}

/**
 * The parts of a plain select for controls that compose Reka's select themselves, such as the
 * font picker and the size fields of the properties panel.
 */
export function useSelectUI({ contentVariants, ...ui }: SelectUI = {}) {
  return slotClasses(select(contentVariants), ui)
}
