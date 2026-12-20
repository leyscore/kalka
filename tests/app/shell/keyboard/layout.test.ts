import { describe, expect, test } from 'bun:test'

import { matchKeyBindingPress, parseKeybinding } from 'tinykeys'

import { shortcutCode, withLayoutCode } from '@/app/shell/keyboard/layout'

import { asDouble } from '#tests/helpers/doubles'

type Press = { key: string; code: string; shift?: boolean; alt?: boolean; altGraph?: boolean }

/** A key pressed with the platform's shortcut modifier, as tinykeys reads it. */
function press({ key, code, shift = false, alt = false, altGraph = false }: Press) {
  const held = new Set(['Control', 'Meta'].filter((name) => name === modifier()))
  if (shift) held.add('Shift')
  if (alt) held.add('Alt')
  if (altGraph) held.add('AltGraph')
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

  test('signs follow the layout: AZERTY zooms out with its minus, on the 6', () => {
    const code = (pressed: Press) => shortcutCode(press(pressed).keyboardEvent)
    expect(code({ key: '-', code: 'Digit6' })).toBe('Minus')
    expect(code({ key: '+', code: 'Equal', shift: true })).toBe('Equal')
    expect(code({ key: '+', code: 'BracketRight' })).toBe('Equal')
    expect(code({ key: '/', code: 'Period', shift: true })).toBe('Slash')
    expect(code({ key: ',', code: 'KeyM' })).toBe('Comma')
    expect(code({ key: 'm', code: 'Semicolon' })).toBe('KeyM')
  })

  test('the digit row keeps working without Shift on AZERTY', () => {
    const code = (pressed: Press) => shortcutCode(press(pressed).keyboardEvent)
    expect(code({ key: '&', code: 'Digit1' })).toBe('Digit1')
    expect(code({ key: '1', code: 'Digit1', shift: true })).toBe('Digit1')
    expect(code({ key: 'Enter', code: 'Enter' })).toBe('Enter')
  })

  test('a sign typed with AltGr keeps its key, so typing [ runs no Ctrl+Alt shortcut', () => {
    const event = press({ key: '[', code: 'Digit5', alt: true, altGraph: true }).keyboardEvent
    expect(shortcutCode(event)).toBe('Digit5')
  })

  test('/ asks the agent on layouts that need Shift to type it', () => {
    const typed = (key: string, code: string, held: string[]) =>
      withLayoutCode(
        asDouble<KeyboardEvent>({
          key,
          code,
          getModifierState: (name: string) => held.includes(name)
        })
      )
    const asks = (event: KeyboardEvent) => matchKeyBindingPress(event, parseKeybinding('Slash')[0])
    // AZERTY: Shift and the colon key; QWERTZ: Shift and the 7; US: the slash key alone.
    expect(asks(typed('/', 'Period', ['Shift']))).toBe(true)
    expect(asks(typed('/', 'Digit7', ['Shift']))).toBe(true)
    expect(asks(typed('/', 'Slash', []))).toBe(true)
    // US Shift+/ types ?, which is not /.
    expect(asks(typed('?', 'Slash', ['Shift']))).toBe(false)
  })

  test('Shift still counts with the shortcut modifier held', () => {
    expect(runs({ key: '/', code: 'Period', shift: true })).toEqual([])
    const event = withLayoutCode(press({ key: '/', code: 'Period', shift: true }).keyboardEvent)
    expect(matchKeyBindingPress(event, parseKeybinding('$mod+Shift+Slash')[0])).toBe(true)
  })

  test('a shortcut still stops the real event', () => {
    const { event, keyboardEvent } = press({ key: 'z', code: 'KeyW' })
    withLayoutCode(keyboardEvent).preventDefault()
    expect(event.defaultPrevented).toBe(true)
  })
})
