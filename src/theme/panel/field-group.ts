import { column, labelText } from '../vocabulary'

/** Fields under one quiet label. */
const panelFieldGroupTheme = {
  slots: {
    container: [column, 'min-w-0 gap-1.5'],
    label: [labelText, 'mb-1 block truncate leading-none text-muted'],
    root: 'min-w-0'
  }
}

export type PanelFieldGroupTheme = typeof panelFieldGroupTheme
export default panelFieldGroupTheme
