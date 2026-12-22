import { tv } from 'tailwind-variants'

import { shellPhoneButton } from '../shell/sidebar'

/** The column every section's content keeps to, centered in the page so a wide window reads well. */
export const settingsColumn = 'mx-auto w-full max-w-[820px] @container/settings'

/** What Settings adds to the app's shell: the path in the bar, and a phone's title and Close. */
export const settingsShell = tv({
  slots: {
    path: 'flex min-w-0 items-center gap-2 text-[13px] text-muted',
    pathIcon: 'size-4 shrink-0 text-surface',
    pathLink:
      'cursor-pointer rounded-sm border-0 bg-transparent p-0 text-muted outline-none hover:text-surface focus-visible:ring-2 focus-visible:ring-accent',
    pathPlace: 'truncate font-medium text-surface',
    phoneTitle: 'min-w-0 flex-1 truncate font-display text-lg font-semibold',
    phoneParent: 'px-5 pt-3 md:hidden',
    phoneClose: shellPhoneButton
  }
})
