import { motionStyles } from '../motion/styles'
import { floatingSurface } from '../overlay'
import { panelFieldBase } from '../panel/field'
import { parts } from '../parts'
import {
  centered,
  clipped,
  column,
  fills,
  labelText,
  noteText,
  optionOff,
  row,
  searchEntry,
  searchGlyph
} from '../vocabulary'

/** Thumbnails to a line of the grid; the up and down keys move by as many. */
export const APP_PICKER_GRID_COLUMNS = 8

/**
 * A titled list to search and choose from, open beside the panel.
 *
 * As a list, each choice is a line: a bare name when `compact`, or a framed thumbnail over a
 * description when `comfortable`. As a grid, the thumbnails stand alone and the footer names the
 * one under the pointer.
 */
const appPickerTheme = parts(
  {
    item: {
      base: [
        row,
        optionOff,
        'w-full cursor-pointer gap-2 rounded px-1 py-1 text-left outline-none select-none data-[highlighted]:bg-hover'
      ],
      on: {
        density: { compact: 'min-h-7', comfortable: '' },
        layout: {
          list: '',
          grid: 'aspect-square justify-center p-0 data-[selected]:ring-1 data-[selected]:ring-primary'
        }
      }
    },
    leading: {
      base: [
        centered,
        'size-8 shrink-0 overflow-hidden rounded border border-border bg-panel-secondary text-muted'
      ],
      on: {
        density: { compact: 'size-5 border-0 bg-transparent' },
        layout: { grid: 'size-full border-0 bg-transparent text-surface' }
      }
    },
    text: { base: fills, on: { layout: { grid: 'sr-only' } } },
    label: 'block truncate text-xs text-surface',
    description: [noteText, 'block truncate text-muted'],
    check: { base: 'size-3 shrink-0 text-primary', on: { layout: { grid: 'hidden' } } },

    list: {
      base: [column, 'min-h-0 gap-2 overflow-y-auto px-2 pb-2'],
      on: { layout: { grid: 'flex-1' } }
    },
    group: { base: '', on: { layout: { grid: 'grid grid-cols-8 gap-0.5' } } },
    groupLabel: {
      base: [labelText, 'px-1 pb-1 text-muted'],
      on: { layout: { grid: 'col-span-full pt-1' } }
    },
    empty: {
      base: [labelText, 'px-1 py-2 text-muted'],
      on: { layout: { grid: 'm-auto max-w-60 text-center' } }
    },
    /** Stands for a choice that is still loading. */
    placeholder: {
      base: 'block h-10 rounded bg-hover motion-safe:animate-pulse',
      on: { layout: { grid: 'aspect-square h-auto' } }
    },

    search: [panelFieldBase, row, 'relative m-2 shrink-0'],
    searchIcon: [searchGlyph, 'size-3.5'],
    input: [searchEntry, fills, 'text-xs'],

    // Lined up with the panel's section headers on one side and the search field on the other.
    header: [row, 'h-9 shrink-0 gap-1.5 border-b border-border pr-2 pl-3'],
    title: [clipped, labelText, 'flex-1 font-semibold text-surface'],
    footer: 'border-t border-border p-1',
    content: {
      base: [
        column,
        'z-[100] max-h-[min(24rem,var(--reka-popper-available-height))] w-64 max-w-[calc(100vw-1rem)] overflow-hidden',
        floatingSurface,
        motionStyles.floating
      ],
      // The grid's height is set, so the picker holds still as results come in and a menu in its
      // search field has room to open.
      on: { layout: { grid: 'h-96 w-80' } }
    }
  },
  { density: 'comfortable', layout: 'list' }
)

export type AppPickerTheme = typeof appPickerTheme
export default appPickerTheme
