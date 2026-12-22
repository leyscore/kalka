import { command, item, SEPARATOR, type AppMenuGroupSchema } from '@/app/shell/menu/item'

/** The Arrange menu: auto layout, alignment and spacing. */
export const ARRANGE_MENU: AppMenuGroupSchema = {
  label: 'Arrange',
  paletteIcon: 'layers',
  items: [
    command('selection.wrapInAutoLayout', 'Wrap in Auto Layout'),
    SEPARATOR,
    item('arrange.align-left', 'Align Left', { message: 'arrangeAlignLeft', shortcut: 'ALT+A' }),
    item('arrange.align-center', 'Align Center', {
      message: 'arrangeAlignCenter',
      shortcut: 'ALT+H'
    }),
    item('arrange.align-right', 'Align Right', { message: 'arrangeAlignRight', shortcut: 'ALT+D' }),
    SEPARATOR,
    item('arrange.align-top', 'Align Top', { message: 'arrangeAlignTop', shortcut: 'ALT+W' }),
    item('arrange.align-middle', 'Align Middle', {
      message: 'arrangeAlignMiddle',
      shortcut: 'ALT+V'
    }),
    item('arrange.align-bottom', 'Align Bottom', {
      message: 'arrangeAlignBottom',
      shortcut: 'ALT+S'
    }),
    SEPARATOR,
    command('selection.distributeHorizontal', 'Distribute Horizontal Spacing'),
    command('selection.distributeVertical', 'Distribute Vertical Spacing'),
    command('selection.tidyUp', 'Tidy Up')
  ]
}
