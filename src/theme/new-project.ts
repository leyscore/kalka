import { tv } from 'tailwind-variants'

/** The New project dialog: the brief, then the pages. */
export const newProject = tv({
  slots: {
    form: 'flex flex-col gap-4',
    field: 'flex flex-col gap-1.5',
    label: 'text-xs font-medium text-label',
    pair: 'grid gap-4 sm:grid-cols-2',
    kinds: 'grid grid-cols-2 gap-2 sm:grid-cols-4',
    kind: 'flex cursor-pointer flex-col items-start gap-2 rounded-xl border border-border px-3 py-2.5 text-left text-xs font-medium text-label transition-colors outline-none hover:border-separator hover:bg-card-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-panel-focus data-[state=checked]:border-accent data-[state=checked]:bg-card data-[state=checked]:text-surface',
    kindIcon: 'size-4',
    back: 'me-auto'
  }
})
