import { tv } from 'tailwind-variants'

import { motionStyles } from '@/theme/motion/styles'

/** The dialog that sets up AI, one question at a time. */
export const aiSetup = tv({
  slots: {
    root: 'flex flex-col gap-3 text-xs text-surface',
    words: 'text-xs leading-relaxed text-muted',
    advanced: 'mr-1 ml-auto',
    welcome: 'rounded-lg border border-accent/25 bg-accent/5 p-4',
    welcomeTitle: 'text-sm font-semibold text-surface',
    welcomeWords: 'mt-2 text-xs leading-relaxed text-muted'
  }
})

/** The ways in to a model a person can have, in named groups of cards. */
export const aiSetupAccess = tv({
  slots: {
    group: 'flex flex-col gap-2',
    title: 'text-[11px] font-semibold text-muted',
    words: 'text-xs leading-relaxed text-muted',
    // Looks like a group's title. Its cards bring their own space, for it to unfold with them.
    more: 'py-1.5 text-[11px] font-semibold text-muted transition-colors hover:text-surface',
    moreCards: 'flex flex-col gap-2 pt-1'
  }
})

/** One agent, provider or server being connected. */
export const aiSetupConnection = tv({
  slots: {
    root: '@container flex flex-col gap-3 rounded-lg border border-hairline bg-group p-3',
    title: 'flex items-center gap-2 text-xs font-semibold text-surface',
    words: 'text-xs leading-relaxed text-muted',
    // The agent's panel is too narrow for the three names side by side.
    servers: 'flex w-full flex-col items-stretch @2xs:flex-row @2xs:items-center',
    server: 'flex items-center gap-1.5'
  }
})

/** The state of signing in, in the place of a field. */
export const aiSetupSignIn = tv({
  slots: {
    root: 'flex flex-wrap items-center justify-between gap-2 rounded bg-input px-3 py-2',
    status: 'flex items-center gap-2 text-xs text-surface',
    done: 'size-3.5 shrink-0 text-success',
    waiting: `size-3.5 shrink-0 ${motionStyles.spinner}`,
    account: 'ml-1 text-muted',
    buttons: 'flex items-center gap-2',
    or: 'text-[11px] font-semibold text-muted'
  }
})
