import { tv } from 'tailwind-variants'

/** A library or an asset in the libraries window: an icon, a name over a detail, and actions. */
export const libraryRow = tv({
  slots: {
    root: 'flex items-center gap-3 border-b border-border py-3',
    icon: 'size-4 text-component',
    text: 'min-w-0 flex-1',
    name: 'truncate text-xs text-surface',
    detail: 'text-[10px] text-muted'
  }
})

/** The list of changes in the publishing window. */
export const libraryChanges = tv({
  slots: {
    root: 'flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-hairline bg-group',
    header: 'flex items-center gap-2 border-b border-border px-3 py-2 text-xs font-medium',
    count: 'ml-auto text-muted',
    loading: 'px-3 py-6 text-center text-xs text-muted',
    list: 'min-h-0 overflow-y-auto',
    row: 'flex items-center gap-3 border-b border-border px-3 py-2.5 last:border-b-0',
    icon: 'flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-canvas text-muted',
    name: 'min-w-0 flex-1 truncate text-xs',
    kind: 'text-[10px] text-muted'
  }
})

/** The two versions of an instance, next to each other or one over the other. */
export const libraryReview = tv({
  slots: {
    title: 'border-b border-border px-4 py-3 text-center text-sm font-medium text-surface',
    warning: 'border-b border-warning-border bg-warning-bg px-4 py-2 text-xs text-warning-text',
    stage: 'relative grid min-h-0 flex-1 bg-canvas',
    version: 'flex min-h-0 flex-col p-4',
    heading: 'text-xs font-semibold text-surface',
    picture: 'flex flex-1 items-center justify-center',
    controls:
      'absolute bottom-3 left-3 flex items-center gap-3 rounded-lg border border-float-border bg-float p-1 shadow-(--float-shadow) backdrop-blur-[28px]',
    slider: 'relative flex w-32 touch-none items-center',
    track: 'relative h-1.5 grow overflow-hidden rounded-full bg-hover',
    range: 'absolute h-full bg-accent',
    thumb:
      'block size-3.5 rounded-full border border-accent bg-panel shadow outline-none focus-visible:ring-2 focus-visible:ring-panel-focus',
    percent: 'w-8 text-right text-[10px] text-muted',
    empty: 'flex min-h-0 flex-1 items-center justify-center text-xs text-muted',
    instances: 'flex items-center gap-2 text-xs text-muted'
  },
  variants: {
    overlay: {
      true: { stage: 'grid-cols-1' },
      false: { stage: 'grid-cols-2' }
    },
    side: { current: { version: 'border-r border-border' }, updated: {} }
  },
  compoundVariants: [{ overlay: true, side: 'updated', class: { version: 'absolute inset-0' } }]
})
