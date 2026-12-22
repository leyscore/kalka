import { parts } from '../parts'

/** A value bound to a variable: the pill that names it and the diamond that binds it. */
const bindingFieldTheme = parts({
  root: 'min-w-0',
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
  pillLabel: 'min-w-0 flex-1 truncate text-[11px] font-medium',
  createForm: 'flex items-center gap-1.5 p-1',
  createInput:
    'h-6 min-w-0 flex-1 rounded border border-transparent bg-panel-field px-2 text-[11px] text-surface outline-none placeholder:text-muted focus:border-panel-focus'
})

export type BindingFieldTheme = typeof bindingFieldTheme
export default bindingFieldTheme
