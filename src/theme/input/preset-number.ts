import { column, row } from '../vocabulary'

/** The menu of usual values and the field for another one: full width until there is room. */
export const presetNumberSizes = { field: 'w-full sm:w-32', select: 'w-full sm:w-44' }

const presetNumberTheme = {
  slots: {
    error: 'text-xs text-error',
    row: [row, 'flex-wrap gap-2'],
    root: [column, 'gap-1']
  }
}

export type PresetNumberTheme = typeof presetNumberTheme
export default presetNumberTheme
