/**
 * The columns: the name, its CSS name while the code shows, a value for each mode, and a narrow
 * one under the button that adds a mode. `--token-modes` is how many value columns there are.
 */
const columns = {
  slot: 'grid items-center gap-3 px-4',
  plain: 'grid-cols-[minmax(9rem,1.2fr)_repeat(var(--token-modes),minmax(7.5rem,1fr))_1.75rem]',
  code: 'grid-cols-[minmax(9rem,1.2fr)_minmax(9rem,1fr)_repeat(var(--token-modes),minmax(7.5rem,1fr))_1.75rem]'
}

const code = 'font-mono text-2xs'

/** The list of tokens: a header, then a card of rows under the name of each group. */
export default {
  slots: {
    root: '@container/tokens-list flex min-h-0 min-w-0 flex-1 flex-col overflow-auto',
    /** As wide as its columns need, so a row and its card scroll sideways together. */
    content: 'flex min-w-min flex-col px-3 pb-6 @2xl/tokens-list:px-6',
    header: [
      columns.slot,
      'sticky top-0 z-10 min-h-12 border-x border-transparent bg-page text-xs text-muted'
    ],
    /** A mode at the top of its column, which opens its settings. */
    mode: [
      '-mx-2 flex min-w-0 cursor-pointer items-center gap-1 rounded-lg border-0 bg-transparent px-2 py-1',
      'text-left outline-none hover:bg-hover data-[state=open]:bg-hover',
      'focus-visible:ring-2 focus-visible:ring-accent'
    ],
    modeWords: 'flex min-w-0 flex-1 flex-col',
    modeName: 'truncate text-sm font-semibold text-surface',
    /** When the mode applies: words in the interface's font, CSS in the code font. */
    modeCondition: [
      'truncate text-xs font-normal text-muted not-data-[code]:first-letter:uppercase',
      'data-[code]:font-mono data-[code]:text-3xs'
    ],
    modeIcon: 'size-3.5 shrink-0 text-muted',
    modeSettings: 'w-72 p-3',
    groups: 'flex flex-col gap-2',
    group: 'px-0.5 pt-3 pb-2 text-sm font-semibold text-surface',
    card: 'overflow-hidden rounded-xl border border-border bg-card',
    empty:
      'rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted',
    footer: 'flex pt-4'
  },
  variants: {
    code: { true: { header: columns.code }, false: { header: columns.plain } }
  }
}

export const tokenRow = {
  slots: {
    root: [
      columns.slot,
      'min-h-12 cursor-pointer border-t border-hairline py-1.5 text-sm text-surface outline-none first:border-t-0',
      'transition-colors duration-150 motion-reduce:transition-none',
      'hover:bg-hover data-[highlighted]:bg-hover data-[state=checked]:bg-accent/15',
      'data-[dragging]:opacity-50',
      // A line where the dragged row would land.
      'data-[drop=before]:shadow-[inset_0_2px_0_var(--color-accent)]',
      'data-[drop=after]:shadow-[inset_0_-2px_0_var(--color-accent)]'
    ],
    name: 'flex min-w-0 flex-col',
    label: 'truncate font-medium',
    description: 'truncate text-xs text-muted',
    cssName: ['truncate text-muted', code],
    value: [
      'flex min-w-0 items-center gap-2 tabular-nums',
      'animate-in fade-in duration-150 motion-reduce:animate-none'
    ],
    swatch: 'size-5 shrink-0 rounded-md',
    expression: ['truncate text-primary', code]
  },
  variants: {
    code: { true: { root: columns.code }, false: { root: columns.plain } }
  }
}

/** What a value looks like, drawn beside it at its own size as far as the row allows. */
export const tokenDrawing = {
  base: 'shrink-0',
  variants: {
    kind: {
      length: 'h-2.5 w-(--drawn) rounded-xs bg-surface/30',
      radius: 'size-5 rounded-tl-(--drawn) border-t-2 border-l-2 border-surface/60',
      size: 'w-7 text-center text-(length:--drawn) leading-none text-surface',
      family: 'w-7 text-center font-(family-name:--drawn) text-base leading-none text-surface'
    }
  }
}

/** The field that takes a cell's place while it is edited. */
export const cellInput = [
  'w-full min-w-0 rounded border border-accent bg-input px-1.5 py-0.5',
  'text-xs text-surface outline-none'
]
