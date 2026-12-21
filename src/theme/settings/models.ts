import { tv } from 'tailwind-variants'

/** The person's models in Settings › Kalka AI, and what shows before one can answer. */
export const modelList = tv({
  slots: {
    root: 'flex flex-col gap-1.5',
    empty:
      'rounded-xl border border-dashed border-hairline px-4 py-3 text-xs leading-relaxed text-muted',
    state: 'mr-1 flex items-center gap-1 text-[11px] text-muted',
    dot: 'size-1.5 rounded-full bg-muted data-[state=configured]:bg-[var(--color-success)]',
    ability: 'rounded-md bg-panel-field px-1.5 py-0.5 text-[11px] text-muted'
  }
})

export const modelRow = {
  root: 'py-3 max-sm:flex-wrap',
  label: 'text-xs',
  description: 'text-[11px] leading-relaxed',
  trailing: 'max-sm:w-full max-sm:justify-end'
}

/**
 * The editor slides over the list on the frosted shell. The shell shows through both, so the
 * list fades away under the editor instead of being painted over.
 */
export const modelDrillIn = {
  base: 'transition-opacity duration-150 inert:opacity-0 motion-reduce:transition-none',
  detail: 'bg-transparent'
}
