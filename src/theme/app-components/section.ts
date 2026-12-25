import { tv } from 'tailwind-variants'

import { clipped, column, row } from '../vocabulary'

/** A component of the person's own app, in the Design panel. */
export const appComponent = tv({
  slots: {
    file: [clipped, 'block font-mono text-3xs text-muted'],
    props: [column, 'mt-1.5 gap-0.5'],
    prop: 'grid min-h-7 grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] items-center gap-2',
    propName: 'truncate text-xs text-muted',
    news: 'mt-2',
    /** What the last edit wrote, as a line of the file with its old words and its new ones. */
    diff: 'flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 font-mono text-2xs leading-relaxed',
    old: 'text-muted line-through decoration-muted/50',
    fresh: 'text-surface',
    place: [row, 'mt-0.5 gap-1 text-3xs text-muted'],
    placeGlyph: 'size-3 shrink-0 text-accent',
    problem: 'text-2xs leading-relaxed text-[var(--color-warning-text)]'
  }
})
