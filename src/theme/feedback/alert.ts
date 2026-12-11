const alertTheme = {
  slots: {
    root: 'flex items-start gap-2.5 rounded-lg border p-3 text-xs',
    icon: 'mt-0.5 size-4 shrink-0',
    content: 'min-w-0 flex-1',
    heading: 'font-medium leading-relaxed',
    description: 'mt-1 leading-relaxed text-surface',
    details: 'mt-2',
    actions: 'mt-2 flex flex-wrap items-center gap-2'
  },
  variants: {
    tone: {
      info: { root: 'border-hairline bg-group text-surface', icon: 'text-muted' },
      success: { root: 'border-success/30 bg-success/5 text-surface', icon: 'text-success' },
      // Like the rest of the panel, with the tone carried by the icon and a hint of the border.
      warning: {
        root: 'border-warning-border/60 bg-group text-surface',
        icon: 'text-warning-text'
      },
      error: { root: 'border-error-border bg-group text-surface', icon: 'text-error' }
    }
  },
  defaultVariants: { tone: 'info' as const }
} as const

export default alertTheme
