/**
 * The columns follow the width the list has, not the panel's: it is a container of its own.
 * `--token-modes` is how many value columns there are. From 42rem (`@2xl`) the CSS name has a
 * column; below, it sits under the token's name.
 */
const columns = [
  'grid items-center gap-3 px-4',
  'grid-cols-[minmax(0,1.4fr)_repeat(var(--token-modes),minmax(6rem,1fr))]',
  '@2xl/tokens-list:grid-cols-[minmax(8rem,1.1fr)_minmax(8rem,1fr)_repeat(var(--token-modes),minmax(7rem,1fr))]'
]

const code = 'font-mono text-[11px]'
const mutedCode = ['truncate text-muted', code]

/** The list of tokens: a header, then rows under the name of their group. */
export default {
  slots: {
    root: '@container/tokens-list flex min-w-0 flex-1 flex-col overflow-auto',
    header: [
      columns,
      'sticky top-0 z-10 py-2 text-[11px] font-medium text-muted',
      'border-b border-hairline bg-float backdrop-blur-xl'
    ],
    headerCSSName: 'hidden @2xl/tokens-list:block',
    mode: 'flex min-w-0 flex-col gap-0.5',
    modeName: 'text-surface',
    /** When the mode applies: words in the interface's font, CSS in the code font. */
    modeCondition: [
      'truncate text-[11px] font-normal text-muted',
      'data-[code]:font-mono data-[code]:text-[10px]'
    ],
    group: 'px-4 pt-3 pb-1 text-[11px] font-semibold text-muted',
    empty: 'px-4 py-8 text-center text-xs text-muted'
  }
}

export const tokenRow = {
  slots: {
    root: [
      columns,
      'cursor-pointer py-1.5 text-xs text-surface outline-none',
      'transition-colors duration-150 motion-reduce:transition-none',
      'hover:bg-hover data-[highlighted]:bg-hover data-[state=checked]:bg-hover',
      'data-[state=checked]:ring-1 data-[state=checked]:ring-accent/40 data-[state=checked]:ring-inset',
      'data-[dragging]:opacity-50',
      // A line where the dragged row would land.
      'data-[drop=before]:shadow-[inset_0_2px_0_var(--color-accent)]',
      'data-[drop=after]:shadow-[inset_0_-2px_0_var(--color-accent)]'
    ],
    name: 'flex min-w-0 flex-col truncate',
    nameLine: 'flex min-w-0 items-center gap-1.5',
    typeIcon: 'size-3 shrink-0 text-muted',
    cssBelow: [mutedCode, '@2xl/tokens-list:hidden'],
    cssColumn: [mutedCode, 'hidden @2xl/tokens-list:block'],
    value: [
      'flex min-w-0 items-center gap-1.5 truncate',
      code,
      'animate-in fade-in duration-150 motion-reduce:animate-none'
    ],
    swatch: 'size-3.5 shrink-0 rounded-sm',
    expression: ['truncate text-primary', code]
  }
}

/** The field that takes a cell's place while it is edited. */
export const cellInput = [
  'w-full min-w-0 rounded border border-accent bg-input px-1.5 py-0.5',
  'text-xs text-surface outline-none'
]
