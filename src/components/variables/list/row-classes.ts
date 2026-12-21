import { tv } from 'tailwind-variants'

import { slotClasses } from '@/components/ui/styles'
import { tokenRow } from '@/theme/tokens/list'

/** The classes of a row, worked out once for the many rows that share them. */
export const rowClasses = slotClasses(tv(tokenRow)())
