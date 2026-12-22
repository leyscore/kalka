import { describe, expect, test } from 'bun:test'

import { buildShortcutCatalog } from '@/app/shell/keyboard/catalog'
import {
  keyboardRows,
  keyLabel,
  keyOfCode,
  keysOfCap,
  readKeyLabels,
  shortcutKeys
} from '@/app/shell/keyboard/keymap'
import { editorShortcutDefinitions } from '@/app/shell/keyboard/registry'

const US = new Map<string, string>()
const AZERTY = new Map([
  ['KeyQ', 'a'],
  ['KeyW', 'z'],
  ['KeyZ', 'w'],
  ['Digit1', '&'],
  ['Digit6', '-']
])

describe('the drawn keyboard', () => {
  test('has the keys the shortcuts take, on a Mac and elsewhere', () => {
    for (const platform of ['mac', 'windows'] as const) {
      const drawn = new Set(keyboardRows(platform).flatMap((row) => row.map(({ id }) => id)))
      const { entries } = buildShortcutCatalog(editorShortcutDefinitions(), platform)
      const missing = entries
        .flatMap((entry) => shortcutKeys(entry, US).flatMap((keys) => [...keys]))
        .filter((key) => !drawn.has(key))
      // A laptop's keyboard has no key of their own for these; the list still names them.
      expect(new Set(missing)).toEqual(new Set(['⌦', 'PageUp', 'PageDown']))
    }
  })

  test('reads either side of a modifier as one key', () => {
    expect(keyOfCode('ShiftRight')).toBe(keyOfCode('ShiftLeft'))
    expect(keyOfCode('KeyA')).toBe('KeyA')
  })

  test('follows what the keyboard types', () => {
    expect(keyLabel('KeyQ', AZERTY)).toBe('A')
    expect(keysOfCap('Z', AZERTY)).toEqual(['KeyW'])
    expect(keysOfCap('Z', US)).toEqual(['KeyZ'])
    expect(keysOfCap('-', AZERTY)).toEqual(['Digit6'])
    expect(keyLabel('Digit1', AZERTY)).toBe('1')
  })

  test('spreads a cap that stands for several keys', () => {
    expect(keysOfCap('0–9', US)).toHaveLength(10)
    expect(shortcutKeys({ keys: [['⇧', '⌘', 'Z']] }, US)).toEqual([
      new Set(['Shift', 'Meta', 'KeyZ'])
    ])
  })

  test('draws a US keyboard where the browser does not say or refuses', async () => {
    expect(await readKeyLabels({})).toEqual(US)
    const refused = { keyboard: { getLayoutMap: () => Promise.reject(new Error('denied')) } }
    expect(await readKeyLabels(refused)).toEqual(US)
  })
})
