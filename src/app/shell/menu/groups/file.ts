import { check, item, SEPARATOR, submenu, type AppMenuGroupSchema } from '@/app/shell/menu/item'

/** The File menu: opening, saving, exporting and the document's colour profile. */
export const FILE_MENU: AppMenuGroupSchema = {
  label: 'File',
  paletteIcon: 'file',
  items: [
    item('new', 'New', { message: 'new', shortcut: 'MOD+N' }),
    // Figma's ⇧⌘N; another editor window exists only in the desktop app.
    item('new-window', 'New Window', {
      message: 'newWindow',
      shortcut: 'MOD+SHIFT+N',
      target: 'desktop'
    }),
    item('open', 'Open…', { message: 'open', shortcut: 'MOD+O' }),
    item('open-folder', 'Open Folder…', { message: 'openFolder', target: 'native' }),
    item('open-recent', 'Open Recent', { target: 'native' }),
    item('open-storage-workspace', 'Open Shared Storage…', {
      message: 'openStorageWorkspace',
      handler: 'shell'
    }),
    item('import-claude-design', 'Import Claude Design Project…', {
      message: 'importClaudeDesign'
    }),
    // Figma's ⇧⌘K is Create component set here.
    item('place-image', 'Place Image/Video…', { message: 'placeImage' }),
    SEPARATOR,
    item('save', 'Save', { message: 'save', shortcut: 'MOD+S' }),
    item('save-as', 'Save As…', { message: 'saveAs', shortcut: 'MOD+SHIFT+S' }),
    item('save-as-folder', 'Save As Folder…', { message: 'saveAsFolder', target: 'native' }),
    item('save-to-storage', 'Save to Shared Storage…', { message: 'saveToStorage' }),
    item('duplicate-file', 'Duplicate', { message: 'duplicateFile' }),
    item('save-to-version-history', 'Save to Version History…', {
      message: 'saveToVersionHistory',
      shortcut: 'MOD+ALT+S'
    }),
    item('revert-to-saved', 'Revert to Saved', { message: 'revertToSaved' }),
    SEPARATOR,
    submenu(
      'export-selection',
      'Export Selection',
      [
        item('export-png', 'PNG', { palette: { icon: 'download', label: 'exportSelectionAsPNG' } }),
        item('export-svg', 'SVG', { palette: { icon: 'download', label: 'exportSelectionAsSVG' } }),
        item('export-pptx', 'PPTX', {
          palette: { icon: 'download', label: 'exportSelectionAsPPTX' }
        }),
        item('export-fig', '.fig', { palette: { icon: 'download', label: 'exportSelectionAsFig' } })
      ],
      { message: 'exportSelection', palette: { icon: 'download' }, shortcut: 'MOD+SHIFT+E' }
    ),
    item('export-frames-pdf', 'Export Frames to PDF…', {
      message: 'exportFramesToPDF',
      palette: { icon: 'download' }
    }),
    item('prepare-launch', 'Prepare for Launch…', {
      message: 'prepareLaunch',
      palette: { icon: 'file', keywords: ['SEO', 'Google', 'favicon', 'share image', 'publish'] }
    }),
    // Figma's File › Color profile: assigning keeps the numbers, converting keeps the look.
    submenu(
      'color-profile',
      'Color Profile',
      [
        check('color-profile-srgb', 'sRGB'),
        check('color-profile-p3', 'Display P3'),
        SEPARATOR,
        item('color-profile-convert-srgb', 'Convert Colors to sRGB', {
          message: 'convertColorsToSRGB'
        }),
        item('color-profile-convert-p3', 'Convert Colors to Display P3', {
          message: 'convertColorsToDisplayP3'
        })
      ],
      { message: 'colorProfile' }
    ),
    SEPARATOR,
    check('autosave', 'Autosave', { message: 'autosave' }),
    item('close', 'Close Tab', { message: 'closeTab', shortcut: 'MOD+W' }),
    // A browser keeps ⇧⌘T for its own tabs, so there the menu and the palette reopen one.
    item('reopen-closed-tab', 'Reopen Closed Tab', {
      message: 'reopenClosedTab',
      shortcut: 'MOD+SHIFT+T'
    })
  ]
}
