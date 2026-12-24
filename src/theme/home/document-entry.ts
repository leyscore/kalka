import { tv } from 'tailwind-variants'

/** A file on Home, its picture, name and date: a card in the grid, one line in the list. */
export const documentEntry = tv({
  slots: {
    root: 'group min-w-0',
    trigger:
      'w-full min-w-0 cursor-pointer text-left focus-visible:outline-none disabled:opacity-50',
    preview: 'relative block aspect-[16/10] overflow-hidden bg-card ring-1 ring-border ring-inset',
    image: 'absolute inset-0 size-full bg-white object-cover object-top',
    fallback: 'absolute inset-0 m-auto text-muted/40',
    body: 'flex items-center gap-x-2 gap-y-0.5',
    name: 'block min-w-0 flex-1 truncate text-sm font-medium text-surface',
    metadata: 'block w-full truncate text-2xs text-muted tabular-nums first-letter:uppercase',
    /** Says what kind of file it is when that is not a saved one, such as a draft. */
    badge:
      'inline-flex h-[18px] shrink-0 items-center rounded-md bg-card px-1.5 text-2xs font-medium text-muted ring-1 ring-hairline ring-inset',
    actions: 'flex items-center'
  },
  variants: {
    view: {
      grid: {
        root: 'relative',
        /** Over the preview's top corner, shown on hover or focus, as a frame's own controls. */
        actions:
          'absolute top-2 right-2 rounded-md bg-panel/90 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100',
        trigger: 'flex h-full flex-col gap-2',
        preview:
          'rounded-xl outline-2 outline-transparent transition-[outline-color] group-hover:outline-accent group-focus-visible:outline-accent',
        fallback: 'size-8',
        /** Under the preview: the name and its badge on one line, the date on the next. */
        body: 'order-last flex-none flex-wrap px-px',
        name: 'transition-colors group-hover:text-accent'
      },
      list: {
        root: 'flex items-center rounded-lg hover:bg-hover',
        trigger:
          'flex flex-1 items-center gap-3 rounded-lg px-2 py-1.5 focus-visible:ring-2 focus-visible:ring-accent/50',
        preview: 'order-first w-12 shrink-0 rounded-md',
        fallback: 'size-4',
        /** The badge follows the name, and the date ends the line; on a phone it goes under. */
        body: 'min-w-0 flex-1 flex-wrap sm:flex-nowrap',
        name: 'sm:flex-initial',
        metadata: 'sm:ml-auto sm:w-auto sm:shrink-0 sm:pl-6 sm:text-xs',
        /** As wide on a file without a menu, so the dates stay in one column. */
        actions: 'w-10 shrink-0 justify-center'
      }
    }
  },
  defaultVariants: { view: 'grid' }
})
