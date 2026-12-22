import { panelFieldBase, panelFieldState } from '../panel/field'
import { row } from '../vocabulary'

/** What sits inside a field's edges, such as an icon before the text or a button after it. */
export const inputAdornment = {
  root: [row, 'relative min-w-0 shrink-0'].join(' '),
  trailing: [row, 'absolute inset-y-0 right-2 gap-1 text-muted'].join(' '),
  leading: [row, 'pointer-events-none absolute inset-y-0 left-3 text-muted'].join(' ')
}

/**
 * A field that is typed in. Text longer than a narrow panel ends in an ellipsis rather than a
 * cut letter, and digits keep their columns.
 */
export default {
  base: [panelFieldBase, 'w-full text-ellipsis tabular-nums'],
  variants: {
    // The panel's own fields leave the placeholder at the text's strength.
    tone: { default: 'placeholder:text-muted', panel: '' },
    size: { md: 'h-8 px-3 text-xs', sm: 'h-7 px-2.5 text-xs', xs: 'h-6 px-2 text-[11px]' },
    density: { comfortable: 'h-12 px-3.5 text-base', compact: '' },
    state: panelFieldState
  },
  defaultVariants: { state: 'idle' as const, size: 'xs' as const, tone: 'default' as const }
}
