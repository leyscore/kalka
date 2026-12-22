import { tv } from 'tailwind-variants'

/** The ways to an AI in Settings › Models: those set up, and those that can be. */
export const modelConnection = tv({
  slots: {
    empty:
      'rounded-xl border border-dashed border-hairline px-4 py-3 text-[13px] leading-relaxed text-muted',
    mark: 'grid size-8 shrink-0 place-items-center rounded-lg bg-panel-field text-surface',
    words: 'min-w-0 flex-1',
    name: 'block truncate text-[13px] font-medium text-surface',
    about: 'flex min-w-0 flex-wrap gap-x-2',
    model: 'truncate text-surface',
    kind: 'block text-xs text-muted',
    state:
      'flex shrink-0 items-center gap-1.5 text-xs text-muted data-[state=connected]:text-success',
    dot: 'size-1.5 rounded-full bg-current',
    chevron: 'size-3.5 shrink-0 text-muted',
    /** A connection's own models, one step in from it. */
    models: 'flex flex-col divide-y divide-hairline border-t border-hairline pl-11',
    ability: 'rounded-md bg-panel-field px-1.5 py-0.5 text-[11px] text-muted',
    find: 'flex items-center gap-2',
    search: 'min-w-0 flex-1',
    provider: 'flex min-h-12 items-center gap-3 px-4 py-2.5',
    nothing: 'px-4 py-3 text-center text-[13px] text-muted',
    note: 'px-0.5 text-xs text-muted'
  }
})

const ROW = 'rounded-none border-0 bg-transparent px-4 not-last:border-b'

export const connectionRow = {
  root: `${ROW} min-h-12 first:rounded-t-xl last:rounded-b-xl`,
  label: 'text-[13px]',
  description: 'text-xs',
  trailing: 'gap-2'
}

export const modelRow = {
  root: ROW,
  label: 'text-[13px]',
  description: 'text-xs',
  trailing: 'gap-1.5'
}

/** The chevron stands at the end, where the other rows have theirs. */
export const connectionFold = {
  header: 'gap-0',
  trigger: 'min-h-12 cursor-pointer gap-3 px-4 py-2.5',
  label: 'flex min-w-0 flex-1 items-center gap-3',
  icon: 'order-last'
}

/**
 * The editor slides over the list on the frosted shell. The shell shows through both, so the
 * list fades away under the editor instead of being painted over.
 */
export const modelDrillIn = {
  base: 'transition-opacity duration-150 inert:opacity-0 motion-reduce:transition-none',
  detail: 'bg-transparent'
}
