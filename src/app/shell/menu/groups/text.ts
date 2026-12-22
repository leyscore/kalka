import { item, SEPARATOR, submenu, type AppMenuGroupSchema } from '@/app/shell/menu/item'

/** The Text menu: character styles, lists, alignment and Figma's stepping shortcuts. */
export const TEXT_MENU: AppMenuGroupSchema = {
  label: 'Text',
  paletteIcon: 'type',
  items: [
    item('text.bold', 'Bold', { message: 'bold', shortcut: 'MOD+B' }),
    item('text.italic', 'Italic', { message: 'italic', shortcut: 'MOD+I' }),
    item('text.underline', 'Underline', { message: 'underline', shortcut: 'MOD+U' }),
    item('text.strikethrough', 'Strikethrough', {
      message: 'strikethrough',
      shortcut: 'MOD+SHIFT+X'
    }),
    // ⌘K is the command palette's key outside text being edited, so no native accelerator.
    item('text.link', 'Create Link', {
      message: 'createTextLink',
      shortcut: 'MOD+K',
      accelerator: ''
    }),
    SEPARATOR,
    item('text.list-bulleted', 'Bulleted List', {
      message: 'bulletedList',
      shortcut: 'MOD+SHIFT+8'
    }),
    item('text.list-numbered', 'Numbered List', {
      message: 'numberedList',
      shortcut: 'MOD+SHIFT+7'
    }),
    SEPARATOR,
    submenu(
      'text.alignment',
      'Alignment',
      [
        item('text.align-left', 'Text Align Left', {
          message: 'textAlignLeft',
          shortcut: 'MOD+ALT+L'
        }),
        item('text.align-center', 'Text Align Center', {
          message: 'textAlignCenter',
          shortcut: 'MOD+ALT+T'
        }),
        item('text.align-right', 'Text Align Right', {
          message: 'textAlignRight',
          shortcut: 'MOD+ALT+R'
        }),
        item('text.align-justified', 'Text Align Justified', {
          message: 'textAlignJustified',
          shortcut: 'MOD+ALT+J'
        })
      ],
      { message: 'textAlignment' }
    ),
    // Figma's > and < keys, which are Shift with . and , on the keyboards it names them on.
    submenu(
      'text.adjust',
      'Adjust',
      [
        item('text.font-size-up', 'Increase Font Size', {
          message: 'increaseFontSize',
          shortcut: 'MOD+SHIFT+.'
        }),
        item('text.font-size-down', 'Decrease Font Size', {
          message: 'decreaseFontSize',
          shortcut: 'MOD+SHIFT+,'
        }),
        item('text.font-weight-up', 'Increase Font Weight', {
          message: 'increaseFontWeight',
          shortcut: 'MOD+ALT+.'
        }),
        item('text.font-weight-down', 'Decrease Font Weight', {
          message: 'decreaseFontWeight',
          shortcut: 'MOD+ALT+,'
        }),
        item('text.line-height-up', 'Increase Line Height', {
          message: 'increaseLineHeight',
          shortcut: 'ALT+SHIFT+.'
        }),
        item('text.line-height-down', 'Decrease Line Height', {
          message: 'decreaseLineHeight',
          shortcut: 'ALT+SHIFT+,'
        }),
        item('text.letter-spacing-up', 'Increase Letter Spacing', {
          message: 'increaseLetterSpacing',
          shortcut: 'ALT+.'
        }),
        item('text.letter-spacing-down', 'Decrease Letter Spacing', {
          message: 'decreaseLetterSpacing',
          shortcut: 'ALT+,'
        })
      ],
      { message: 'textAdjust' }
    )
  ]
}
