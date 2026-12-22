import { tv } from 'tailwind-variants'

import { parts } from '../parts'
import { accentRing } from '../vocabulary'

/** A fill's sample that opens its picker; the preview lies over the button without taking clicks. */
export const fillSwatchTrigger = tv(
  parts(
    {
      preview: 'pointer-events-none absolute inset-0',
      swatch: 'size-full',
      root: {
        base: [
          accentRing,
          'shrink-0 cursor-pointer rounded-sm border-0 bg-transparent p-0 disabled:cursor-not-allowed disabled:opacity-50'
        ],
        on: { size: { md: 'size-5', sm: 'size-4' } }
      }
    },
    { size: 'sm' }
  )
)
