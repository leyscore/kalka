import { describe, expect, test } from 'bun:test'

import { registersAccelerator, runsMenuClick } from '../src/handlers/menu-accelerator'

/** Bare keys the editor's menu uses, such as `I` for the eyedropper and Backspace for Delete. */
const BARE_KEYS = ['I', 'N', 'Backspace', 'Shift+A', 'Shift+0', "Shift+'", '[', ']', 'PageUp']
const MODIFIED_KEYS = ['CmdOrCtrl+S', 'CmdOrCtrl+Shift+N', 'CmdOrCtrl+Alt+C', 'Alt+F4', 'Ctrl+I']

describe('menu accelerators', () => {
  test('keys typed in a text field never reach the menu on Windows and Linux', () => {
    for (const platform of ['win32', 'linux'] as const) {
      for (const key of BARE_KEYS) expect(registersAccelerator(key, platform)).toBe(false)
    }
  })

  test('keys with Ctrl, Alt or Cmd stay with the system', () => {
    for (const platform of ['win32', 'linux'] as const) {
      for (const key of MODIFIED_KEYS) expect(registersAccelerator(key, platform)).toBe(true)
    }
  })

  test('the Mac shows every accelerator, since it cannot leave one out', () => {
    for (const key of [...BARE_KEYS, ...MODIFIED_KEYS])
      expect(registersAccelerator(key, 'darwin')).toBe(true)
  })

  test('a bare key the page passed on to the menu is typing, not a command', () => {
    for (const key of BARE_KEYS) expect(runsMenuClick(key, true)).toBe(false)
  })

  test('a click, or a key with Ctrl, Alt or Cmd, still runs the item', () => {
    for (const key of BARE_KEYS) {
      expect(runsMenuClick(key, false)).toBe(true)
      expect(runsMenuClick(key, undefined)).toBe(true)
    }
    for (const key of MODIFIED_KEYS) expect(runsMenuClick(key, true)).toBe(true)
    expect(runsMenuClick(undefined, true)).toBe(true)
  })
})
