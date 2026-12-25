import { tv } from 'tailwind-variants'

/**
 * Home's page: the question, the request to the agent, the sizes to start from and the ways to
 * bring a file in, centered in the room the files leave; the files under them.
 */
export const homeHero = {
  root: 'relative flex shrink-0 grow scroll-mt-14 flex-col items-center justify-center gap-5 px-1 py-10 text-center text-surface sm:px-4',
  title:
    'font-display text-[clamp(26px,3.2vw,34px)] leading-tight font-semibold tracking-[-0.03em] text-balance',
  prompt: 'w-full max-w-[760px]',
  /** A list page's files, centered in that panel as the team pages are, at Home's width. */
  listContent: 'mx-auto w-full max-w-[1040px]',
  /** The files, under the start block on Home or filling the page of a list. */
  files: tv({
    base: 'mx-auto flex w-full max-w-[920px] shrink-0 flex-col pb-8 text-surface sm:px-8',
    variants: { list: { true: 'mx-0 max-w-none flex-1 pt-6 sm:pt-10' } }
  })
} as const

/** Under the question: a new project, or one there is already, side by side. */
export const homeProject = tv({
  slots: {
    root: 'grid w-full max-w-[760px] gap-2 sm:grid-cols-2',
    choice:
      'flex min-w-0 cursor-pointer items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left transition-colors outline-none hover:border-separator hover:bg-card-hover focus-visible:ring-2 focus-visible:ring-panel-focus',
    icon: 'size-5 shrink-0 text-muted',
    words: 'flex min-w-0 flex-col gap-0.5',
    name: 'text-sm font-semibold text-surface',
    hint: 'text-xs text-muted'
  }
})

/** The request to the agent: the chat's field, larger, with what a pasted link can become. */
export const homePrompt = tv({
  slots: {
    root: 'relative text-left',
    model: '@container flex min-w-0 items-center gap-1',
    connect: 'size-3.5'
  }
})

/**
 * Over the sizes, under a request that is only a link: whose link it is, and three things to do
 * with it. It floats, so the page stays still while a link is typed.
 */
export const homeLink = tv({
  slots: {
    root: 'absolute inset-x-0 top-full z-10 mt-2 flex flex-col gap-2.5 rounded-2xl border border-border bg-panel p-3 shadow-(--shell-shadow) motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1',
    ask: 'flex min-w-0 items-center gap-2 px-0.5 text-sm',
    askIcon: 'size-3.5 shrink-0 text-muted',
    host: 'min-w-0 truncate font-semibold text-surface',
    question: 'shrink-0 text-muted',
    choices: 'grid gap-2 sm:grid-cols-3',
    choice:
      'flex cursor-pointer flex-col items-start gap-1 rounded-xl border border-border p-3 text-left transition-colors outline-none hover:border-separator hover:bg-card-hover focus-visible:ring-2 focus-visible:ring-panel-focus disabled:cursor-default disabled:opacity-60 aria-busy:opacity-100',
    icon: 'mb-1 size-4 text-muted',
    busy: 'mb-1 size-4 animate-spin text-link',
    name: 'text-sm font-semibold text-surface',
    hint: 'text-xs text-muted'
  }
})

/** The sizes under the request: quiet chips, each with its frame drawn to its proportions. */
export const sizeChip = tv({
  slots: {
    root: 'flex h-12 min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border border-border ps-2.5 pe-3 text-muted transition-[background-color,border-color,color] duration-150 outline-none hover:border-separator hover:bg-card-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-panel-focus',
    device: 'flex size-[26px] shrink-0 items-center justify-center',
    outline: 'rounded-[2px] border-[1.5px] border-current',
    body: 'flex min-w-0 flex-col items-start gap-px text-left',
    name: 'max-w-full truncate text-sm font-semibold text-surface',
    detail: 'text-2xs text-muted tabular-nums'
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

/** The sizes in columns, narrower than the request over them. */
export const homeSizes = 'grid w-full max-w-[720px] grid-cols-2 gap-2 sm:grid-cols-3'

/** The ways to bring something in, as quiet text buttons on two centered lines. */
export const homeActions = 'flex max-w-[760px] flex-wrap items-center justify-center gap-x-1'
export const homeAction =
  'inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-sm font-medium text-label transition-colors outline-none hover:bg-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-panel-focus'

/** The title over the files: a quiet Recent on Home, or the place a list shows. */
export const filesHeading = tv({
  base: 'm-0 truncate font-semibold text-surface',
  variants: { place: { home: 'text-md', files: 'font-display text-2xl tracking-[-0.03em]' } }
})

/** The files under the title: cards in columns, or rows whose pictures line up with the title. */
export const filesLayout = tv({
  variants: {
    view: {
      grid: 'grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-4',
      list: '-mx-2 flex flex-col gap-0.5'
    }
  }
})

/** What a list says in place of files: a search that found none, or a place still empty. */
export const filesNote = tv({
  base: 'rounded-xl bg-card px-4 text-muted',
  variants: {
    kind: {
      nothing: 'py-8 text-center text-xs',
      place: 'py-3 text-sm',
      /** A place to set up first, with the button that does it at the end of the line. */
      setup: 'flex flex-wrap items-center justify-between gap-3 py-3 text-sm'
    }
  }
})

/** The storage provider and bucket next to the tabs, with a dot for a configured workspace. */
export const storageChip =
  'inline-flex h-[26px] min-w-0 items-center gap-1.5 self-center rounded-full bg-card px-2.5 text-xs text-muted'

/** The file search: a quiet field, as soft as the files around it. */
export const homeSearch = {
  input:
    'h-[36px] rounded-xl border-border bg-transparent pl-[34px] text-sm placeholder:text-muted hover:border-separator',
  leading: 'left-3'
}

/** The sample file among the recent files: a blue card listing the first steps to take on it. */
export const sampleTile = {
  root: 'flex min-w-0 flex-col gap-2',
  label:
    'flex cursor-pointer flex-col gap-0.5 rounded-sm px-px text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
  name: 'max-w-full truncate text-sm font-medium text-surface',
  metadata: 'text-2xs text-muted',
  panel:
    'flex aspect-[16/10] flex-col justify-end gap-px overflow-hidden rounded-xl bg-accent p-1.5',
  step: 'flex min-h-7 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-left text-2xs leading-tight font-medium text-white [&>svg]:shrink-0 transition-colors outline-none hover:bg-white/16 focus-visible:ring-2 focus-visible:ring-white/70'
} as const
