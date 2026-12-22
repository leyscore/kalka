import { tv } from 'tailwind-variants'

/** A labelled field of a Settings editor: its name, its control, then what is wrong or helpful. */
export const settingsField = tv({
  slots: {
    root: 'flex flex-col gap-1',
    header: 'flex items-center justify-between',
    label: 'text-[13px] text-surface',
    error: 'text-xs text-error',
    hint: 'text-[11px] leading-relaxed text-muted'
  }
})

/** The name of a part of an editor, on a line across the form. */
export const settingsFormPart = tv({
  slots: {
    root: 'flex items-center gap-2 pt-1',
    title: 'text-[11px] font-medium text-muted',
    line: 'h-px flex-1 bg-border'
  }
})

/** An editor's rarer options, folded in a card at the end of its fields. */
export const settingsMore = {
  root: 'rounded-xl border border-hairline bg-group',
  trigger: 'px-2.5 py-2 text-[11px] text-muted hover:text-surface',
  icon: 'size-3'
}

export const modelOptions = tv({
  slots: {
    root: 'flex flex-col gap-3 border-t border-hairline p-2.5',
    title: 'text-[11px] font-medium text-surface',
    words: 'mt-0.5 text-[11px] text-muted',
    list: 'flex flex-col gap-2',
    line: 'flex items-center justify-between gap-3',
    name: 'text-[11px] text-muted',
    answer: 'text-[11px] text-surface',
    after: 'mt-1 text-[11px] text-muted',
    limit: 'border-t border-hairline pt-2.5'
  }
})

/** The stack of an editor's fields. `column` keeps a lone key from stretching across the page. */
export const settingsFields = tv({
  base: 'flex min-w-0 flex-col',
  variants: {
    gap: {
      tight: 'gap-3',
      wide: 'gap-4',
      column: 'w-full max-w-md gap-5',
      label: 'gap-1.5 text-xs text-surface'
    }
  }
})
