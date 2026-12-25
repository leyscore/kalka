import { row } from '../vocabulary'

/** One entry of a list in the properties, such as a fill: its fields, its buttons at the end. */
export default {
  slots: {
    remove: '',
    rail: [row, '-mr-[5px] ml-1.5 h-7 shrink-0 gap-0.5'],
    content: [row, 'min-w-0 gap-1.5'],
    details: 'col-span-2 min-w-0',
    root: 'group grid min-h-7 grid-cols-[minmax(0,1fr)_auto] items-center gap-y-1.5 py-0.5'
  }
}
