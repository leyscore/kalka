import { motionStyles } from '../motion/styles'
import { floatingSurface } from '../overlay'
import { panelFieldBase } from '../panel/field'
import {
  clipped,
  fills,
  labelText,
  noteText,
  optionCheck,
  optionOff,
  row,
  searchEntry,
  searchGlyph
} from '../vocabulary'

/** A select for long lists: the open list starts with a field that searches it. */
const appComboboxTheme = {
  slots: {
    item: [
      row,
      optionOff,
      'relative min-h-8 cursor-pointer gap-2 rounded py-1 pr-2 pl-6 text-surface outline-none select-none'
    ],
    indicator: optionCheck,
    meta: [noteText, 'shrink-0 rounded bg-accent/10 px-1 py-px text-primary'],
    description: [noteText, 'truncate font-mono text-muted'],
    groupLabel: [labelText, 'px-2 pt-1.5 pb-1 text-muted'],
    empty: [labelText, 'px-2 py-4 text-center text-muted'],
    viewport: 'max-h-64 min-h-0 overflow-y-auto p-0.5',
    searchIcon: [searchGlyph, 'size-3'],
    input: [searchEntry, fills, labelText],
    search: [row, 'relative m-1 h-7 shrink-0 rounded-md border border-transparent bg-panel-field'],
    content: [
      labelText,
      'z-[110] flex max-h-[min(18rem,var(--reka-popper-available-height))] flex-col min-w-[var(--reka-combobox-trigger-width)] overflow-hidden',
      floatingSurface,
      motionStyles.floating
    ],
    chevron: 'ml-1 size-3 shrink-0 text-muted',
    value: [clipped, labelText, 'flex-1 text-left text-surface'],
    trigger: [
      panelFieldBase,
      row,
      'w-full justify-between px-2 aria-invalid:border-error aria-invalid:focus:ring-error/25'
    ]
  }
}

export type AppComboboxTheme = typeof appComboboxTheme
export default appComboboxTheme
