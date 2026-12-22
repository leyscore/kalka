/** The box of every field in the properties panel: borderless until it is focused. */
export const panelFieldBase = [
  'h-7 min-w-0 rounded-md border border-transparent bg-panel-field text-surface outline-none',
  'transition-[background-color,border-color] duration-150 hover:bg-panel-field-hover',
  'focus:border-panel-focus focus:bg-panel-field-hover focus-visible:border-panel-focus',
  'focus-within:border-panel-focus focus-within:bg-panel-field-hover',
  'disabled:cursor-not-allowed disabled:text-muted disabled:opacity-60'
].join(' ')

/** What a field's value is, beyond a plain one. */
export const panelFieldState = {
  invalid: 'border-error focus:border-error focus-visible:border-error',
  bound: 'text-component',
  mixed: 'text-muted placeholder:text-muted',
  idle: ''
} as const

export const panelIconButtonBase =
  'flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent bg-transparent text-muted outline-none transition-colors duration-150 hover:bg-panel-field hover:text-surface focus-visible:border-panel-focus disabled:cursor-not-allowed disabled:opacity-50'
