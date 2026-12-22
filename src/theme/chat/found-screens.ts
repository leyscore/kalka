import { tv } from 'tailwind-variants'

/** The screens an agent found, in large over the canvas, with what to do of them at the foot. */
export const foundScreensTheme = tv({
  slots: {
    root: '@container absolute inset-0 z-20 flex flex-col bg-canvas outline-none motion-safe:animate-float-in',
    header: 'flex items-center gap-2.5 px-8 pt-7 pb-3',
    creature: 'size-6 shrink-0 text-surface',
    title: 'min-w-0 truncate font-display text-base font-semibold text-surface',
    count: 'shrink-0 text-xs text-muted tabular-nums',
    close: 'ml-auto shrink-0',
    screens: 'flex min-h-0 flex-1 flex-wrap content-start gap-6 overflow-y-auto px-8 pt-3 pb-24',
    screen:
      'group flex max-w-full cursor-pointer flex-col gap-2 text-left outline-none data-[state=on]:text-surface',
    picture:
      'relative rounded-xl ring-1 ring-hairline transition-shadow group-hover:ring-muted group-focus-visible:ring-2 group-focus-visible:ring-panel-focus group-data-[state=on]:ring-2 group-data-[state=on]:ring-accent',
    // Four phone screens side by side, as an agent usually shows, fit the canvas's width.
    image:
      'h-[clamp(11rem,54cqw-4.75rem,min(40vh,420px))] w-auto max-w-full rounded-xl bg-panel object-contain',
    badge:
      'absolute -top-2 -right-2 grid size-6 place-items-center rounded-full bg-accent text-white',
    badgeIcon: 'size-3.5',
    words: 'flex w-0 min-w-full flex-col px-0.5',
    name: 'truncate text-sm font-medium text-surface',
    source: 'truncate text-2xs text-muted',
    bar: 'absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-float-border bg-float py-2 pr-2 pl-4 shadow-(--float-shadow)',
    picked: 'mr-1 text-xs whitespace-nowrap text-surface tabular-nums'
  },
  variants: {
    // The full-screen canvas has the top bar and the chat over it.
    islands: { true: { header: 'pt-20' } }
  }
})
