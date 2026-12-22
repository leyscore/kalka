import { tv } from 'tailwind-variants'

/** A file on Home: in the grid a card with its preview, its name and date under it; else a row. */
export const documentEntry = tv({
  slots: {
    root: 'group min-w-0',
    trigger:
      'w-full min-w-0 cursor-pointer text-left focus-visible:outline-none disabled:opacity-50',
    preview:
      'relative block aspect-[16/10] rounded-xl bg-card ring-1 ring-border ring-inset transition-[outline-color] outline-2 outline-transparent group-hover:outline-accent group-focus-visible:outline-accent',
    image: 'absolute inset-0 size-full rounded-xl bg-white object-cover object-top',
    fallback: 'absolute inset-0 m-auto size-8 text-muted/40',
    icon: 'size-4 shrink-0 text-primary',
    body: 'min-w-0 flex-1',
    name: 'block truncate text-[13px] font-medium text-surface transition-colors group-hover:text-accent',
    metadata: 'block shrink-0 truncate text-[11px] text-muted tabular-nums',
    /** Says what kind of file it is when that is not a saved one, such as a draft. */
    badge:
      'inline-flex h-[18px] shrink-0 items-center rounded-md bg-card px-1.5 text-[11px] font-medium text-muted ring-1 ring-hairline ring-inset',
    trailingMetadata: 'hidden shrink-0 text-xs text-muted sm:inline',
    actions: 'flex shrink-0 items-center gap-1'
  },
  variants: {
    view: {
      grid: {
        root: 'relative',
        /** Over the preview's top corner, shown on hover or focus, as a frame's own controls. */
        actions:
          'absolute top-2 right-2 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100',
        trigger: 'flex h-full flex-col gap-2',
        /** Under the preview: the name and its badge on one line, the date on the next. */
        body: 'order-last flex flex-none flex-wrap items-center gap-x-2 gap-y-0.5 px-px',
        name: 'min-w-0 flex-1',
        metadata: 'w-full first-letter:uppercase',
        trailingMetadata: 'hidden sm:hidden'
      },
      list: {
        root: 'flex items-center border-b border-hairline last:border-b-0 hover:bg-card',
        trigger:
          'flex min-h-14 items-center gap-3 rounded-none px-3 py-2 focus-visible:ring-2 focus-visible:ring-accent/50 sm:min-h-0 sm:px-4 sm:py-3',
        name: 'text-[13px] font-semibold group-hover:text-surface',
        metadata: 'mt-0.5 font-sans text-xs sm:hidden'
      }
    }
  },
  defaultVariants: { view: 'grid' }
})
