import { motionStyles } from '../motion/styles'
import { floatingSurface } from '../overlay'
import { panelFieldBase } from '../panel/field'

const appComboboxTheme = {
  slots: {
    trigger: [
      panelFieldBase,
      'flex w-full min-w-0 items-center justify-between px-2 aria-invalid:border-error aria-invalid:focus:ring-error/25'
    ],
    value: 'min-w-0 flex-1 truncate text-left text-[11px] text-surface',
    chevron: 'ml-1 size-3 shrink-0 text-muted',
    content: [
      'z-[110] flex max-h-[min(18rem,var(--reka-popper-available-height))] min-w-[var(--reka-combobox-trigger-width)] flex-col overflow-hidden text-[11px]',
      floatingSurface,
      motionStyles.floating
    ],
    search:
      'relative m-1 flex h-7 shrink-0 items-center rounded-md border border-transparent bg-panel-field',
    input:
      'h-full min-w-0 flex-1 bg-transparent pr-2 pl-7 text-[11px] text-surface outline-none placeholder:text-muted',
    searchIcon: 'pointer-events-none absolute left-2 size-3 text-muted',
    viewport: 'max-h-64 min-h-0 overflow-y-auto p-0.5',
    empty: 'px-2 py-4 text-center text-[11px] text-muted',
    groupLabel: 'px-2 pt-1.5 pb-1 text-[11px] text-muted',
    item: 'relative flex min-h-8 cursor-pointer items-center gap-2 rounded py-1 pr-2 pl-6 text-surface outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
    indicator: 'absolute left-1.5 inline-flex items-center justify-center',
    description: 'truncate font-mono text-[10px] text-muted',
    meta: 'shrink-0 rounded bg-accent/10 px-1 py-px text-[10px] text-primary'
  }
}

export type AppComboboxTheme = typeof appComboboxTheme
export default appComboboxTheme
