import { fills, row } from '../vocabulary'

/** A paint in the properties panel: its sample, then its value and, past a rule, its opacity. */
export default {
  slots: {
    value: [row, fills, 'px-1'],
    opacity: 'h-full w-13 flex-none shrink-0',
    divider: 'h-4 w-px shrink-0 bg-muted/40',
    preview: [row, 'shrink-0 pl-1'],
    binding: [row, 'shrink-0 pr-0.5'],
    root: [
      row,
      fills,
      'h-7 overflow-hidden rounded-md border border-transparent bg-panel-field text-xs transition-colors hover:bg-panel-field-hover focus-within:border-panel-focus focus-within:bg-panel-field-hover'
    ]
  }
}
