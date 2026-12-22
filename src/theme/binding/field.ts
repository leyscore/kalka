const bindingFieldTheme = {
  slots: {
    /**
     * An unbound field keeps its diamond out of sight until the pointer or the keyboard is there.
     * Beside the menu of a width or height it takes no room either, which long numbers need.
     */
    root: [
      'min-w-0 [&:not(:hover):not(:focus-within)_[data-slot=trigger][data-state=unbound]:not([data-open])]:pointer-fine:opacity-0',
      '[&:not(:hover):not(:focus-within):has([data-slot=sizing-trigger])_[data-slot=trigger][data-state=unbound]:not([data-open])]:pointer-fine:w-0'
    ],
    pill: 'flex min-w-0 flex-1 items-center overflow-hidden rounded-sm px-1 text-component outline-none',
    pillLabel: 'min-w-0 flex-1 truncate text-[11px] font-medium',
    trigger:
      'flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-transparent bg-transparent text-muted outline-none transition-colors hover:text-surface focus-visible:border-panel-focus data-[open]:bg-hover data-[open]:text-component disabled:opacity-0 data-[disabled]:opacity-0',
    createForm: 'flex items-center gap-1.5 p-1',
    createInput:
      'h-6 min-w-0 flex-1 rounded border border-transparent bg-panel-field px-2 text-[11px] text-surface outline-none placeholder:text-muted focus:border-panel-focus'
  },
  variants: {
    state: {
      unbound: {},
      mixed: {},
      bound: { trigger: 'text-component opacity-100' },
      unresolved: { trigger: 'text-error opacity-100', pill: 'text-error' }
    },
    open: { true: { trigger: 'bg-hover text-component opacity-100' } },
    disabled: {
      true: {
        trigger: 'pointer-events-none opacity-0',
        pill: 'text-muted opacity-60'
      }
    },
    derived: { true: { pill: 'text-muted' } }
  }
}

export type BindingFieldTheme = typeof bindingFieldTheme
export default bindingFieldTheme
