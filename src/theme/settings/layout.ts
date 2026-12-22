import { tv } from 'tailwind-variants'

/** One line of a Settings group: what the setting is on the left, its control on the right. */
export const settingsLine = tv({
  slots: {
    root: 'flex min-h-12 items-center justify-between gap-4 px-4 py-2.5',
    text: 'min-w-0',
    title: 'block text-[13px] font-medium text-surface',
    description: 'mt-0.5 block text-muted',
    control: 'shrink-0'
  },
  variants: {
    /** `switch` is a line whose words also press its control; `row` holds any control. */
    kind: {
      switch: { description: 'text-xs' },
      row: { description: 'text-xs' }
    },
    /** The control drops under the words on a phone. */
    stacked: { true: { root: 'max-sm:flex-col max-sm:items-stretch' } }
  }
})

/** The top of every page: its name and what it is for. */
export const settingsHeading = tv({
  slots: {
    root: 'mb-6',
    title: 'm-0 font-display text-2xl font-semibold tracking-[-0.03em] text-surface max-md:sr-only',
    purpose: 'm-0 mt-1 text-sm leading-relaxed text-muted'
  }
})

/** A part of a page: its words on the left and its choices on the right when there is room. */
export const settingsSection = tv({
  slots: {
    root: 'flex flex-col gap-2.5 in-data-[slot=settings-page]:border-t in-data-[slot=settings-page]:border-hairline in-data-[slot=settings-page]:pt-6 @2xl/settings:grid @2xl/settings:grid-cols-[12.5rem_minmax(0,1fr)] @2xl/settings:gap-x-8',
    header:
      'flex min-h-7 items-center justify-between gap-4 px-0.5 @2xl/settings:flex-col @2xl/settings:items-start @2xl/settings:justify-start @2xl/settings:gap-3 @2xl/settings:px-0',
    words: 'min-w-0 flex-1 @2xl/settings:flex-none',
    title: 'text-[13px] font-semibold text-surface',
    description: 'mt-1 text-[13px] leading-normal text-muted',
    actions: 'shrink-0',
    body: 'flex min-w-0 flex-col gap-2.5'
  }
})

/** The mark of something still waiting for its key, address or bucket. */
export const setupTag =
  'rounded-md bg-surface/[0.08] px-2 py-0.5 text-[11px] font-medium text-surface shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-surface)_8%,transparent)]'

/** A page of Settings that fills the panel and scrolls inside it. */
export const settingsFill = 'flex min-h-0 min-w-0 flex-1 flex-col'

/** Output kept as the tool wrote it, folded behind a message people can read. */
export const technicalOutput =
  'max-h-40 overflow-auto rounded-md border border-hairline bg-panel-field p-2 font-mono text-[11px] whitespace-pre-wrap text-muted'

/** The parts of a page, one under the other. */
export const settingsParts = tv({
  base: 'flex flex-col',
  variants: { gap: { usual: 'gap-6', roomy: 'gap-8', rows: 'gap-1.5' } },
  defaultVariants: { gap: 'usual' }
})

/** The tile an icon sits on at the start of a row. */
export const rowBadge = tv({
  base: 'flex size-8 items-center justify-center bg-panel-field',
  variants: { round: { medium: 'rounded-md', large: 'rounded-lg' } }
})
