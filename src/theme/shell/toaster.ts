import { tv } from 'tailwind-variants'

/**
 * In a document, notifications join the column of notices at the top of the canvas; elsewhere
 * they take the top centre of the window.
 */
export const toasterTheme = tv({
  base: 'flex flex-col-reverse items-center gap-2',
  variants: {
    place: {
      canvas: 'w-full empty:hidden',
      window: 'fixed inset-x-0 top-12 z-[9999] mx-auto w-80 max-w-full'
    }
  }
})
