import { column, row } from '../vocabulary'

const fullHeight = [column, 'min-h-0 flex-1']

/** A list and the detail that slides in over it, under a bar that leads back. */
export default {
  slots: {
    detail: [column, 'absolute inset-0 z-10 min-h-0 bg-panel'],
    header: [row, 'shrink-0 gap-1 border-b border-border px-1.5 py-1'],
    body: fullHeight,
    base: fullHeight,
    root: [fullHeight, 'relative']
  }
}
