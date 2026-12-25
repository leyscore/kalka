import { tv } from 'tailwind-variants'

/**
 * Home's page: the question, the request to the agent and one line of ways to start; the files
 * under them. All share one width, 760 px.
 */
export const homeHero = {
  /** The page as it scrolls: its height is what the request is centered in. */
  page: 'flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-[max(0.75rem,env(safe-area-inset-left))] [container-type:size] md:px-0',
  /** Starts low enough for the request's field to be centered: its middle is
   * 150 px under the top of the title, 133 on a phone. */
  root: 'relative flex shrink-0 scroll-mt-14 flex-col items-center gap-6 px-1 pt-[max(3rem,calc(50cqh-133px))] pb-14 text-center text-surface sm:px-4 sm:pt-[max(3rem,calc(50cqh-150px))]',
  title:
    'font-display text-[clamp(30px,4vw,44px)] leading-tight font-semibold tracking-[-0.03em] text-balance',
  prompt: 'w-full max-w-[760px]',
  /** A list page's files, centered in that panel as the team pages are, at Home's width. */
  listContent: '@container/files mx-auto w-full max-w-[1040px]',
  /** The files, under the start block on Home or filling the page of a list. */
  files: tv({
    base: 'mx-auto flex w-full max-w-[824px] shrink-0 flex-col pb-8 text-surface sm:px-8',
    variants: { list: { true: 'mx-0 max-w-none flex-1 pt-6 sm:pt-10' } }
  })
} as const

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

/** The sizes under the request: blank sheets drawn to their proportions, standing on one line. */
export const sizeSheet = tv({
  slots: {
    root: 'group/size flex min-w-0 cursor-pointer flex-col items-center gap-2 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-panel-focus',
    stand: 'flex h-[54px] items-end',
    sheet:
      'flex items-center justify-center rounded-[4px] bg-(--size-sheet) text-muted shadow-[0_1px_2px_rgb(0_0_0/0.16)] ring-1 ring-hairline transition-transform duration-200 ease-out group-hover/size:text-surface motion-safe:group-hover/size:-translate-y-1',
    name: 'max-w-full truncate text-sm font-medium text-surface',
    detail: '-mt-1.5 text-2xs text-muted tabular-nums'
  },
  variants: {
    custom: {
      true: {
        sheet: 'size-11 border border-dashed border-muted/60 bg-transparent shadow-none ring-0'
      }
    }
  }
})

/** The sizes in columns, as wide as the request over them. */
export const homeSizes = 'grid w-full max-w-[760px] grid-cols-3 gap-x-2 gap-y-4 sm:grid-cols-6'

/** The line under the request: a new project, a folder to open, and the panel of other ways. */
export const homeActions = 'flex max-w-[760px] flex-wrap items-center justify-center gap-x-2'
export const homeAction = tv({
  base: 'inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm transition-colors outline-none hover:bg-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-panel-focus data-[state=open]:bg-hover data-[state=open]:text-surface',
  variants: { main: { true: 'font-semibold text-surface', false: 'font-medium text-muted' } },
  defaultVariants: { main: false }
})

/** The panel of other ways to start: the sizes, then the ways to bring something in. */
export const homeWays = {
  panel:
    'z-50 flex max-h-(--reka-popover-content-available-height) w-[min(620px,calc(100vw-1.5rem))] flex-col gap-3 overflow-y-auto rounded-2xl px-3 pt-3 pb-2 text-surface',
  chevron: 'size-3.5 transition-transform in-data-[state=open]:rotate-180',
  list: 'grid border-t border-hairline pt-2 sm:grid-cols-2'
} as const
export const homeWay =
  'flex h-9 min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-sm text-surface transition-colors outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-panel-focus [&>svg]:shrink-0 [&>svg]:text-muted'

/** The title over the files: a quiet Recent on Home, or the place a list shows. */
export const filesHeading = tv({
  base: 'm-0 truncate font-semibold text-surface',
  variants: { place: { home: 'text-md', files: 'font-display text-2xl tracking-[-0.03em]' } }
})

/** The files under the title: folders in columns, or rows whose pictures line up with the title. */
export const filesLayout = tv({
  variants: {
    view: {
      grid: 'grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 @5xl/files:grid-cols-4',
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

/** The sample file among the recent files: a folder whose sheet lists the first steps to take. */
export const sampleTile = {
  root: 'min-w-0',
  label:
    'flex w-full cursor-pointer flex-col gap-0.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
  name: 'max-w-full truncate text-sm font-medium text-surface',
  metadata: 'text-2xs text-(--folder-quiet)',
  panel: 'flex flex-col p-1',
  step: 'flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-left text-2xs leading-tight font-medium text-surface [&>svg]:shrink-0 [&>svg]:text-muted transition-colors outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-panel-focus'
} as const
