import { item, SEPARATOR, type AppMenuGroupSchema } from '@/app/shell/menu/item'

/**
 * Figma's Vector menu. Join and Delete and heal act on the points chosen in a path being edited,
 * so their keys stay with the canvas: no native accelerator takes ⌘J from the AI panel or
 * Shift+Delete from text fields.
 */
export const VECTOR_MENU: AppMenuGroupSchema = {
  label: 'Vector',
  paletteIcon: 'pencil',
  items: [
    item('vector.join', 'Join Selection', {
      message: 'joinSelection',
      shortcut: 'MOD+J',
      accelerator: ''
    }),
    item('vector.smooth-join', 'Smooth Join Selection', {
      message: 'smoothJoinSelection',
      shortcut: 'MOD+SHIFT+J',
      accelerator: ''
    }),
    item('vector.delete-and-heal', 'Delete and Heal Selection', {
      message: 'deleteAndHealSelection',
      shortcut: 'SHIFT+⌫',
      accelerator: ''
    }),
    SEPARATOR,
    item('vector.simplify', 'Simplify Vector…', { message: 'simplifyVector' }),
    item('vector.reverse', 'Reverse Path Direction', { message: 'reversePathDirection' }),
    item('vector.offset', 'Offset Path…', { message: 'offsetPath' })
  ]
}
