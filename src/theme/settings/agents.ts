import { tv } from 'tailwind-variants'

import { motionStyles } from '@/theme/motion/styles'

/** What an agent needs on this computer: a list of checks, and what to run by hand. */
export const agentSetup = tv({
  slots: {
    words: 'text-xs leading-relaxed text-muted',
    checking: 'flex items-center gap-2 text-xs text-surface',
    spinner: `size-3.5 shrink-0 ${motionStyles.spinner}`,
    checks: 'flex flex-col gap-1.5',
    buttons: 'flex items-center gap-2'
  }
})

export const agentSetupCheck = tv({
  slots: {
    root: 'flex items-center gap-2 text-xs text-surface',
    icon: 'size-3.5 shrink-0',
    words: 'flex-1'
  },
  variants: { ready: { true: { icon: 'text-success' }, false: { icon: 'text-muted' } } }
})
