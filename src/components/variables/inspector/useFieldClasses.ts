import { tv } from 'tailwind-variants'

import { slotClasses } from '@/components/ui/styles'
import theme from '@/theme/tokens/inspector'

/** The classes of an inspector's fields, which are the same wherever the inspector is drawn. */
export function useFieldClasses() {
  return slotClasses(tv(theme)())
}
