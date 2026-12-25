import {
  check,
  command,
  item,
  SEPARATOR,
  submenu,
  type AppMenuGroupSchema
} from '@/app/shell/menu/item'

/** The View menu: zoom, what the canvas shows, preferences and the interface around it. */
export const VIEW_MENU: AppMenuGroupSchema = {
  label: 'View',
  paletteIcon: 'eye',
  items: [
    command('view.zoom100', 'Zoom to 100%'),
    command('view.zoomFit', 'Zoom to Fit'),
    command('view.zoomSelection', 'Zoom to Selection'),
    item('zoom-in', 'Zoom In', { message: 'zoomIn', shortcut: 'MOD+=' }),
    item('zoom-out', 'Zoom Out', { message: 'zoomOut', shortcut: 'MOD+-' }),
    item('zoom-50', 'Zoom to 50%', { message: 'zoomTo50' }),
    item('zoom-200', 'Zoom to 200%', { message: 'zoomTo200' }),
    SEPARATOR,
    item('zoom-previous-frame', 'Zoom to Previous Frame', {
      message: 'zoomToPreviousFrame',
      shortcut: 'SHIFT+N'
    }),
    item('zoom-next-frame', 'Zoom to Next Frame', { message: 'zoomToNextFrame', shortcut: 'N' }),
    item('previous-page', 'Previous Page', { message: 'previousPage', shortcut: 'PageUp' }),
    item('next-page', 'Next Page', { message: 'nextPage', shortcut: 'PageDown' }),
    SEPARATOR,
    item('view-split-right', 'Split Right', { message: 'splitRight' }),
    item('view-split-down', 'Split Down', { message: 'splitDown' }),
    SEPARATOR,
    item('variables', 'Variables…', {
      message: 'variables',
      palette: {
        icon: 'variables',
        keywords: ['tokens', 'design tokens', 'css variables', 'collections', 'modes', 'theme']
      }
    }),
    SEPARATOR,
    check('view-rulers', 'Rulers', { message: 'rulers', shortcut: 'SHIFT+R' }),
    // The grid only becomes visible at high zoom, as in Figma.
    check('view-pixel-grid', 'Pixel Grid', { message: 'pixelGrid', shortcut: "SHIFT+'" }),
    // Figma's Windows key; Ctrl+G is Group there, so Ctrl+G is added on the Mac only.
    check('view-layout-grids', 'Layout Grids', {
      message: 'layoutGrids',
      shortcut: 'CTRL+SHIFT+4'
    }),
    check('view-screen-arrows', 'Arrows Between Screens', { message: 'screenArrows' }),
    // Figma's Cmd+Y shows outlines; Kalka keeps Cmd+Y for Redo, so the items have no key.
    submenu(
      'view-outlines',
      'Outlines',
      [
        check('view-outlines-all', 'Show Outlines', { message: 'showOutlines' }),
        check('view-outlines-selection', 'Show Outlines for Selection', {
          message: 'showOutlinesForSelection'
        }),
        SEPARATOR,
        check('view-outlines-hidden', 'Include Hidden Layers', { message: 'includeHiddenLayers' }),
        check('view-outlines-bounds', 'Include Object Bounds', { message: 'includeObjectBounds' })
      ],
      { message: 'outlines' }
    ),
    check('view-mask-outlines', 'Mask Outlines', { message: 'maskOutlines' }),
    check('view-frame-outlines', 'Frame Outlines', { message: 'frameOutlines' }),
    submenu(
      'view-pixel-preview',
      'Pixel Preview',
      [
        check('view-pixel-preview-off', 'Disabled', { message: 'pixelPreviewDisabled' }),
        check('view-pixel-preview-1x', '1x'),
        check('view-pixel-preview-2x', '2x')
      ],
      { message: 'pixelPreview' }
    ),
    submenu(
      'view-color-vision',
      'Color Blindness',
      [
        check('view-color-vision-off', 'Off', { message: 'colorVisionOff' }),
        check('view-color-vision-protanopia', 'No Red (Protanopia)', { message: 'protanopia' }),
        check('view-color-vision-deuteranopia', 'No Green (Deuteranopia)', {
          message: 'deuteranopia'
        }),
        check('view-color-vision-tritanopia', 'No Blue (Tritanopia)', { message: 'tritanopia' }),
        check('view-color-vision-achromatopsia', 'No Color (Achromatopsia)', {
          message: 'achromatopsia'
        })
      ],
      { message: 'colorVision' }
    ),
    check('view-multiplayer-cursors', 'Multiplayer Cursors', {
      message: 'multiplayerCursors',
      shortcut: 'ALT+MOD+\\'
    }),
    check('view-design-issues', 'Design Issues', { message: 'designIssues', handler: 'shell' }),
    SEPARATOR,
    submenu(
      'theme',
      'Theme',
      [
        check('theme-light', 'Light', { message: 'themeLight', handler: 'shell' }),
        check('theme-dark', 'Dark', { message: 'themeDark', handler: 'shell' }),
        check('theme-auto', 'Auto', { message: 'themeAuto', handler: 'shell' })
      ],
      { message: 'theme' }
    ),
    item('language', 'Language', { message: 'language', target: 'browser' }),
    SEPARATOR,
    submenu(
      'preferences',
      'Preferences',
      [
        check('snap-geometry', 'Snap to Geometry', { message: 'snapToGeometry', handler: 'shell' }),
        check('snap-objects', 'Snap to Objects', { message: 'snapToObjects', handler: 'shell' }),
        check('snap-pixel-grid', 'Snap to Pixel Grid', {
          message: 'snapToPixelGrid',
          shortcut: "MOD+SHIFT+'",
          handler: 'shell'
        }),
        SEPARATOR,
        check('keep-tool-selected', 'Keep Tool Selected After Use', {
          message: 'keepToolSelected',
          handler: 'shell'
        }),
        check('rename-duplicated-layers', 'Rename Duplicated Layers', {
          message: 'renameDuplicatedLayers',
          handler: 'shell'
        }),
        item('nudge-amount', 'Nudge Amount…', { message: 'nudgeAmount', handler: 'shell' }),
        SEPARATOR,
        item('settings', 'Settings…', {
          message: 'settings',
          shortcut: 'MOD+,',
          accelerator: 'CmdOrCtrl+,',
          handler: 'shell'
        })
      ],
      { message: 'preferences' }
    ),
    item('keyboard-shortcuts', 'Keyboard Shortcuts', {
      message: 'keyboardShortcuts',
      shortcut: 'CTRL+SHIFT+?',
      accelerator: 'Ctrl+Shift+/'
    }),
    item('documentation', 'Documentation', { message: 'documentation', handler: 'shell' }),
    // The desktop app has About in its application menu, as the system's own panel.
    item('about-kalka', 'About Kalka', { message: 'aboutKalka', target: 'browser' }),
    SEPARATOR,
    item('toggle-ui', 'Toggle UI', { message: 'toggleUI', shortcut: 'MOD+\\' }),
    item('toggle-islands', 'Full-Screen Canvas', {
      message: 'fullScreenCanvas',
      shortcut: 'MOD+SHIFT+\\'
    }),
    item('reset-panel-widths', 'Reset Panel Widths', { message: 'resetPanelWidths' }),
    item('toggle-preview', 'Preview', { message: 'togglePreview', shortcut: 'MOD+ALT+↩' }),
    item('preview-window', 'Preview in New Window', { message: 'previewWindow' }),
    SEPARATOR,
    item('dev-tools', 'Developer Tools', { accelerator: 'CmdOrCtrl+Alt+I', target: 'native' })
  ]
}
