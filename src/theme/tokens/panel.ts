import { shellFrame } from '@/theme/shell/sidebar'

/** Narrower than 40rem, the panel shows one thing at a time: the list, or a detail over it. */
export const TOKENS_COMPACT_BELOW = 640

/** From 56rem there is room for collections and groups in a sidebar of their own. */
export const TOKENS_SIDEBAR_FROM = 896

const framed = shellFrame({ joined: true })

/** The frame of the variables: the bar of a page, the sidebar, the heading and the stylesheet. */
export default {
  slots: {
    root: ['@container/tokens', 'flex min-h-0 flex-1 flex-col'],
    /** The bar over a page: where one is, and the way back. */
    bar: 'flex h-11 shrink-0 items-center gap-0.5 px-3',
    frame: 'flex min-h-0 min-w-0 flex-1 flex-col',
    /** The list and what is beside it. */
    body: 'flex min-h-0 flex-1 overflow-hidden',
    main: 'flex min-w-0 flex-1 flex-col',
    /** The name of the collection, how much it holds, and what narrows its list. */
    heading: 'flex shrink-0 items-end gap-3 px-6 pt-6 pb-4',
    titleRow: 'flex min-w-0 items-center gap-1.5',
    title:
      'm-0 truncate font-display text-2xl leading-tight font-semibold tracking-[-0.03em] text-surface',
    titleMenu: [
      'flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent',
      'text-muted outline-none hover:bg-hover hover:text-surface data-[state=open]:bg-hover',
      'focus-visible:ring-2 focus-visible:ring-accent'
    ],
    purpose: 'm-0 mt-1 text-sm text-muted',
    tools: 'ml-auto flex shrink-0 items-center gap-1',
    tabs: 'flex shrink-0 items-center gap-1 px-6 pt-3',
    /** The two rows of controls above the list when the panel is compact. */
    compactBar: 'flex shrink-0 flex-col gap-2 border-b border-border p-3',
    stylesheet: 'flex shrink-0 flex-col',
    stylesheetBar: 'flex items-center gap-2 px-4 py-1.5',
    stylesheetName: 'text-xs font-semibold text-surface'
  },
  variants: {
    /** Over the whole editor, with the frame every page of the app has. */
    page: { true: { root: 'bg-canvas', frame: framed.frame({ class: 'flex-col max-md:p-0' }) } },
    /** `full` is a detail behind the back button, which then has the whole panel. */
    layout: {
      side: { stylesheet: 'h-56 border-t border-border' },
      full: { stylesheet: 'min-h-0 flex-1' }
    }
  },
  defaultVariants: { layout: 'side' as const }
}

/** Collections, each with its groups under it while it is open, indented by `--depth`. */
export const tokensSidebar = {
  slots: {
    root: 'flex w-60 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-hairline bg-panel p-3',
    header: 'flex items-center gap-1',
    heading: 'mt-3 mb-0.5 flex items-center justify-between pl-2.5 text-xs text-muted',
    item: [
      'flex h-8 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent',
      'pr-2.5 pl-2.5 text-left text-sm text-surface outline-none',
      'hover:bg-hover data-[active]:bg-hover data-[active]:font-medium',
      'focus-visible:ring-2 focus-visible:ring-accent'
    ],
    icon: 'size-4 shrink-0',
    label: 'min-w-0 flex-1 truncate',
    count: 'text-xs font-normal text-muted tabular-nums',
    footer: 'mt-auto pt-3'
  },
  variants: {
    /** A group, under the words of its collection. */
    nested: {
      true: {
        item: 'pl-[calc(2.25rem+var(--depth,0)*0.75rem)] text-muted data-[active]:text-surface'
      }
    }
  }
}

/** A document without variables yet: what they are for, and three ways to begin. */
export const tokensStart = {
  slots: {
    root: 'mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 overflow-y-auto p-6',
    title: 'm-0 font-display text-2xl font-semibold tracking-[-0.03em] text-surface',
    hint: 'm-0 mt-1.5 text-md text-muted',
    cards: 'grid gap-3 @2xl/tokens:grid-cols-3',
    card: [
      'flex cursor-pointer flex-col items-start gap-1 rounded-xl border border-border bg-card p-4 text-left',
      'transition-colors outline-none hover:bg-card-hover focus-visible:ring-2 focus-visible:ring-accent',
      'disabled:pointer-events-none disabled:opacity-50'
    ],
    cardIcon: 'mb-2 size-5 text-surface',
    cardTitle: 'text-md font-medium text-surface',
    cardHint: 'text-sm leading-normal text-muted'
  }
}
