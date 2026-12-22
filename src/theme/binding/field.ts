import { parts } from '../parts'

/** A value bound to a variable: the pill that names it and the diamond that binds it. */
const bindingFieldTheme = parts({
  /**
   * An unbound field keeps its diamond out of sight until the pointer or the keyboard is there.
   * Beside the menu of a width or height it takes no room either, which long numbers need.
   */
  root: [
    'min-w-0 [&:not(:hover):not(:focus-within)_[data-slot=trigger][data-state=unbound]:not([data-open])]:pointer-fine:opacity-0',
    '[&:not(:hover):not(:focus-within):has([data-slot=sizing-trigger])_[data-slot=trigger][data-state=unbound]:not([data-open])]:pointer-fine:w-0'
  ],
  trigger: {
    base: 'flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-transparent bg-transparent text-muted outline-none transition-colors hover:text-surface focus-visible:border-panel-focus data-[open]:bg-hover data-[open]:text-component disabled:opacity-0 data-[disabled]:opacity-0',
    on: {
      state: {
        unbound: '',
        mixed: '',
        bound: 'text-component opacity-100',
        unresolved: 'text-error opacity-100'
      },
      open: { true: 'bg-hover text-component opacity-100' },
      disabled: { true: 'pointer-events-none opacity-0' }
    }
  },
  pill: {
    base: 'flex min-w-0 flex-1 items-center overflow-hidden rounded-sm px-1 text-component outline-none',
    on: {
      state: { unresolved: 'text-error' },
      disabled: { true: 'text-muted opacity-60' },
      derived: { true: 'text-muted' }
    }
  },
  pillLabel: 'min-w-0 flex-1 truncate text-2xs font-medium',
  createForm: 'flex items-center gap-1.5 p-1',
  createInput:
    'h-6 min-w-0 flex-1 rounded border border-transparent bg-panel-field px-2 text-2xs text-surface outline-none placeholder:text-muted tab-focus:border-panel-focus'
})

export type BindingFieldTheme = typeof bindingFieldTheme
export default bindingFieldTheme
