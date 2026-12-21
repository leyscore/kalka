import { command, item, SEPARATOR, submenu, type AppMenuGroupSchema } from '@/app/shell/menu/item'

/** The Edit menu: history, the clipboard and choosing layers. */
export const EDIT_MENU: AppMenuGroupSchema = {
  label: 'Edit',
  paletteIcon: 'pencil',
  items: [
    command('edit.undo', 'Undo'),
    command('edit.redo', 'Redo'),
    SEPARATOR,
    item('copy', 'Copy', { message: 'copy', shortcut: 'MOD+C' }),
    item('cut', 'Cut', { message: 'cut', shortcut: 'MOD+X' }),
    item('paste', 'Paste', { message: 'paste', shortcut: 'MOD+V' }),
    item('paste-over-selection', 'Paste Over Selection', {
      message: 'pasteOverSelection',
      shortcut: 'MOD+SHIFT+V'
    }),
    item('paste-to-replace', 'Paste to replace', {
      message: 'pasteToReplace',
      shortcut: 'MOD+SHIFT+R'
    }),
    item('copy-properties', 'Copy properties', {
      message: 'copyProperties',
      shortcut: 'MOD+ALT+C'
    }),
    item('paste-properties', 'Paste properties', {
      message: 'pasteProperties',
      shortcut: 'MOD+ALT+V'
    }),
    item('set-default-properties', 'Set Default Properties', { message: 'setDefaultProperties' }),
    item('pick-color', 'Pick Color', { message: 'pickColor', shortcut: 'I' }),
    item('copy-link', 'Copy Link to Selection', {
      message: 'copyLinkToSelection',
      shortcut: 'MOD+L'
    }),
    item('copy-as-png', 'Copy as PNG', { message: 'copyAsPNG', shortcut: 'MOD+SHIFT+C' }),
    command('selection.duplicate', 'Duplicate'),
    command('selection.delete', 'Delete'),
    item('selection.rename', 'Rename Selection…', {
      message: 'renameSelection',
      shortcut: 'MOD+R'
    }),
    item('find', 'Find and Replace…', {
      message: 'find',
      shortcut: 'MOD+F',
      palette: { keywords: ['search', 'replace', 'find', 'text', 'layers'] }
    }),
    SEPARATOR,
    command('selection.selectAll', 'Select All'),
    command('selection.selectInverse', 'Select Inverse'),
    command('selection.selectMatchingLayers', 'Select Matching Layers'),
    submenu(
      'select-all-with-same',
      'Select All with Same',
      [
        command('selection.selectSameFill', 'Fill'),
        command('selection.selectSameStroke', 'Stroke'),
        command('selection.selectSameEffect', 'Effect'),
        command('selection.selectSameText', 'Text Properties'),
        command('selection.selectSameFont', 'Font'),
        command('selection.selectSameInstance', 'Instance'),
        command('selection.selectSameProperties', 'Properties')
      ],
      { message: 'selectAllWithSame' }
    )
  ]
}
