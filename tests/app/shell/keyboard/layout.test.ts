import { describe, expect, test } from 'bun:test'

import { matchKeyBindingPress, parseKeybinding } from 'tinykeys'

import { shortcutCode, withLayoutCode } from '@/app/shell/keyboard/layout'

import { asDouble } from '#tests/helpers/doubles'

type Press = { key: string; code: string; shift?: boolean; alt?: boolean }

/** A key pressed with the platform's shortcut modifier, as tinykeys reads it. */
function press({ key, code, shift = false, alt = false }: Press) {
  const held = new Set(['Control', 'Meta'].filter((name) => name === modifier()))
  if (shift) held.add('Shift')
  if (alt) held.add('Alt')
  const event = {
    key,
    code,
    defaultPrevented: false,
    getModifierState: (name: string) => held.has(name),
    preventDefault() {
      event.defaultPrevented = true
    }
  }
  return { event, keyboardEvent: asDouble<KeyboardEvent>(event) }
}

function modifier() {
  const [[modifiers]] = parseKeybinding('$mod+KeyZ')
  return modifiers[0]
}

const EDITOR = ['$mod+KeyZ', '$mod+KeyW', '$mod+Shift+KeyZ']

/** The bindings among the editor's that a press runs once the layout is applied. */
function runs(pressed: Press): string[] {
  const event = withLayoutCode(press(pressed).keyboardEvent)
  return EDITOR.filter((keys) => {
    const [first] = parseKeybinding(keys)
    return matchKeyBindingPress(event, first)
  })
}

describe('shortcuts and keyboard layouts', () => {
  test('the Z of a QWERTY keyboard undoes', () => {
    expect(runs({ key: 'z', code: 'KeyZ' })).toEqual(['$mod+KeyZ'])
  })

  test('the Z of an AZERTY keyboard undoes, and its W key closes', () => {
    expect(runs({ key: 'z', code: 'KeyW' })).toEqual(['$mod+KeyZ'])
    expect(runs({ key: 'w', code: 'KeyZ' })).toEqual(['$mod+KeyW'])
  })

  test('the Z of a QWERTZ or Dvorak keyboard undoes', () => {
    expect(runs({ key: 'z', code: 'KeyY' })).toEqual(['$mod+KeyZ'])
    expect(runs({ key: 'z', code: 'Slash' })).toEqual(['$mod+KeyZ'])
  })

  test('Shift keeps the layout letter', () => {
    expect(runs({ key: 'Z', code: 'KeyW', shift: true })).toEqual(['$mod+Shift+KeyZ'])
  })

  test('a layout without Latin letters keeps the key position', () => {
    expect(runs({ key: 'я', code: 'KeyZ' })).toEqual(['$mod+KeyZ'])
    expect(shortcutCode(press({ key: 'ç', code: 'KeyC', alt: true }).keyboardEvent)).toBe('KeyC')
  })

  test('keys that are not letters keep their code', () => {
    expect(shortcutCode(press({ key: '&', code: 'Digit1' }).keyboardEvent)).toBe('Digit1')
    expect(shortcutCode(press({ key: 'Enter', code: 'Enter' }).keyboardEvent)).toBe('Enter')
  })

  test('a shortcut still stops the real event', () => {
    const { event, keyboardEvent } = press({ key: 'z', code: 'KeyW' })
    withLayoutCode(keyboardEvent).preventDefault()
    expect(event.defaultPrevented).toBe(true)
  })
})
