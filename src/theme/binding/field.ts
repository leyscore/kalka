import { parts } from '../parts'
import { centered, clipped, fills, labelText, row } from '../vocabulary'

/** A field whose value comes from a variable: the diamond that binds it, and the pill in place. */
const bindingFieldTheme = parts(
  {
    trigger: {
      base: [
        centered,
        'size-5 shrink-0 cursor-pointer rounded-sm border border-transparent bg-transparent text-muted transition-colors outline-none',
        'hover:text-surface focus-visible:border-panel-focus data-[open]:bg-hover data-[open]:text-component',
        'disabled:opacity-0 data-[disabled]:opacity-0'
      ],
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
      base: [row, fills, 'overflow-hidden rounded-sm px-1 text-component outline-none'],
      on: {
        state: { unresolved: 'text-error' },
        disabled: { true: 'text-muted opacity-60' },
        derived: { true: 'text-muted' }
      }
    },
    pillLabel: [clipped, labelText, 'flex-1 font-medium'],
    root: 'min-w-0',
    createForm: [row, 'gap-1.5 p-1'],
    createInput: [
      fills,
      labelText,
      'h-6 rounded border border-transparent bg-panel-field px-2 text-surface outline-none placeholder:text-muted focus:border-panel-focus'
    ]
  },
  { state: 'unbound', open: false, disabled: false, derived: false }
)

export type BindingFieldTheme = typeof bindingFieldTheme
export default bindingFieldTheme
