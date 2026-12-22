import { tv } from 'tailwind-variants'

/**
 * The top of Home, on the shell's neutral ground: the greeting, the request to the agent, the
 * sizes to start from and the ways to bring a file in, in the theme's own text colors.
 */
export const homeHero = {
  root: 'relative flex shrink-0 scroll-mt-14 flex-col items-center gap-6 px-4 pt-10 pb-16 text-center text-surface sm:pt-16 sm:pb-20',
  title:
    'font-display text-[clamp(36px,5.4vw,64px)] leading-none font-semibold tracking-[-0.045em] text-balance',
  prompt: 'w-full max-w-[640px]',
  /** A list page's files, centered in that panel as the team pages are, at Home's width. */
  listContent: 'mx-auto w-full max-w-[1040px]',
  /**
   * The files on a frosted panel like the sidebar's: centered under the greeting on Home, or, on a
   * list page, filling the space beside the sidebar as Settings does.
   */
  files: tv({
    base: 'mx-auto flex w-full max-w-[1104px] flex-col rounded-2xl bg-shell [--color-muted:var(--color-shell-muted)] px-4 pt-8 pb-12 text-surface shadow-[0_0_0_1px_var(--color-shell-border),var(--shell-shadow)] backdrop-blur-[28px] backdrop-saturate-150 sm:px-8 sm:pt-10',
    variants: { list: { true: 'mx-0 mt-3 max-w-none flex-1 md:mt-0' } }
  })
} as const

/** The request to the agent: a quiet field with a send button in the text's color. */
export const homePrompt = tv({
  slots: {
    root: 'flex items-center gap-1.5 rounded-2xl border border-border bg-card py-1.5 pr-1.5 pl-4 text-left transition-[border-color,background-color] duration-150 focus-within:border-separator focus-within:bg-card-hover',
    icon: 'size-5 shrink-0 text-muted',
    input:
      'h-11 min-w-0 flex-1 border-0 bg-transparent text-base text-surface outline-none placeholder:text-muted',
    submit:
      'h-11 shrink-0 cursor-pointer rounded-xl bg-surface px-5 text-[15px] font-semibold text-inverted transition-[background-color,scale] duration-150 outline-none hover:bg-surface/85 focus-visible:ring-2 focus-visible:ring-panel-focus active:scale-[0.97] disabled:cursor-default disabled:opacity-60 motion-reduce:active:scale-100'
  }
})

/** The sizes under the request: quiet chips, each with its frame drawn to its proportions. */
export const sizeChip = tv({
  slots: {
    root: 'flex h-[52px] cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-card ps-2.5 pe-3.5 text-muted transition-[background-color,border-color,color] duration-150 outline-none hover:border-separator hover:bg-card-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-panel-focus',
    device: 'flex size-[26px] shrink-0 items-center justify-center',
    outline: 'rounded-[2px] border-[1.5px] border-current',
    body: 'flex flex-col items-start gap-px text-left',
    name: 'text-[13px] font-semibold text-surface',
    detail: 'text-[11px] text-muted tabular-nums'
  },
  variants: {
    custom: {
      true: {
        device: 'rounded-sm border-[1.5px] border-dashed border-current',
        detail: 'font-sans'
      }
    }
  }
})

/** The ways to bring something in, as quiet text buttons. */
export const homeAction =
  'inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-label transition-colors outline-none hover:bg-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-panel-focus'

/** The title over the files: Recent on Home, or the place a list shows. */
export const filesHeading =
  'm-0 truncate font-display text-2xl font-semibold tracking-[-0.03em] text-surface'

/** The files under the title: cards in columns, or rows on one quiet panel. */
export const filesLayout = tv({
  variants: {
    view: {
      grid: 'grid grid-cols-1 gap-x-5 gap-y-[30px] sm:grid-cols-2 lg:grid-cols-4',
      list: 'overflow-hidden rounded-xl bg-card'
    }
  }
})

/** What a list says in place of files: a search that found none, or a place still empty. */
export const filesNote = tv({
  base: 'rounded-xl bg-card px-4 text-muted',
  variants: {
    kind: {
      nothing: 'py-8 text-center text-xs',
      place: 'py-3 text-[13px]',
      /** A place to set up first, with the button that does it at the end of the line. */
      setup: 'flex flex-wrap items-center justify-between gap-3 py-3 text-[13px]'
    }
  }
})

/** The storage provider and bucket next to the tabs, with a dot for a configured workspace. */
export const storageChip =
  'inline-flex h-[26px] min-w-0 items-center gap-1.5 self-center rounded-full bg-card px-2.5 text-xs text-muted'

/** The file search: a quiet field, as soft as the files around it. */
export const homeSearch = {
  input:
    'h-[36px] rounded-xl border-transparent bg-card pl-[34px] text-[13px] placeholder:text-muted hover:border-transparent hover:bg-card-hover focus:bg-card-hover',
  leading: 'left-3'
}

/**
 * The sample file among the recent files: the brand's blue with its quarter shapes, listing the
 * first steps to take on it.
 */
export const sampleTile = {
  root: 'flex min-w-0 flex-col gap-[7px]',
  label:
    'flex cursor-pointer items-baseline gap-2 rounded-sm px-px text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
  name: 'min-w-0 flex-1 truncate text-[13px] font-medium text-surface',
  metadata: 'shrink-0 text-[11px] text-muted tabular-nums',
  panel:
    '@container/sample relative flex aspect-[16/10] flex-col justify-end gap-px overflow-hidden rounded-lg bg-linear-to-br from-[#4d7af7] to-[#1f3fae] p-2.5 inset-ring inset-ring-white/15',
  // Only a tile tall enough to hold the three steps under them shows the shapes, so they never
  // cover a step's label.
  shapes:
    'absolute top-4 right-4 hidden size-[54px] grid-cols-2 grid-rows-2 gap-[3px] @2xs/sample:grid',
  step: 'flex h-7 cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-[13px] font-medium text-white transition-colors outline-none hover:bg-white/16 focus-visible:ring-2 focus-visible:ring-white/70'
} as const
