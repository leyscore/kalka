import { describe, expect, test } from 'bun:test'

import menuSpec from '../generated/menu.json'
import { registersAccelerator } from '../src/handlers/menu-accelerator'

interface Entry {
  accelerator?: string
  sub?: Entry[]
}

function accelerators(entries: Entry[]): string[] {
  return entries.flatMap((entry) => [
    ...(entry.accelerator ? [entry.accelerator] : []),
    ...accelerators(entry.sub ?? [])
  ])
}

const all = (menuSpec as { items: Entry[] }[]).flatMap((group) => accelerators(group.items))

describe('menu accelerators', () => {
  test('keys typed in a text field never reach the menu on Windows and Linux', () => {
    for (const platform of ['win32', 'linux'] as const) {
      for (const key of ['I', 'N', 'Backspace', 'Shift+A', 'Shift+0', '[', ']', 'PageUp'])
        expect(registersAccelerator(key, platform)).toBe(false)
    }
  })

  test('keys with Ctrl, Alt or Cmd stay with the system', () => {
    for (const key of ['CmdOrCtrl+S', 'CmdOrCtrl+Shift+N', 'CmdOrCtrl+Alt+C', 'Alt+F4'])
      expect(registersAccelerator(key, 'win32')).toBe(true)
  })

  test('the Mac keeps every accelerator, since the page sees keys first', () => {
    for (const key of all) expect(registersAccelerator(key, 'darwin')).toBe(true)
  })

  test('the generated menu has bare keys, so the guard matters', () => {
    expect(all.filter((key) => !registersAccelerator(key, 'win32'))).toContain('I')
  })
})
