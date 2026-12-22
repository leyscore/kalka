/** A link inside a sentence, underlined faintly until hovered, with the leaving-the-app arrow. */
export default {
  slots: {
    icon: 'size-3 shrink-0',
    base: [
      'inline-flex w-fit cursor-pointer items-center gap-1 rounded-sm font-medium text-surface',
      'underline decoration-muted/60 underline-offset-2 hover:decoration-current',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-panel-focus'
    ]
  }
}
