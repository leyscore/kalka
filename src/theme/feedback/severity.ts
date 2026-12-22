import { tv } from 'tailwind-variants'

/** How serious a problem is, as its icon's colour, in the design check and property limits. */
export const severityIcon = tv({
  variants: {
    severity: { info: 'text-issue-info', warning: 'text-issue-warning', error: 'text-issue-error' }
  },
  base: 'size-3 shrink-0'
})
