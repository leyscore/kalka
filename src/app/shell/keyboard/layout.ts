import { createKeybindingsHandler, type KeyBindingMap } from 'tinykeys'

const LATIN_LETTER = /^[a-z]$/i

/**
 * Where a US keyboard has each sign the shortcuts bind, unshifted or with Shift. Another layout
 * puts them elsewhere: AZERTY types - on the 6 and / with Shift on the colon key, QWERTZ types +
 * without Shift. A sign outside this list, such as ) or &, keeps its key's position.
 */
const US_SIGN_CODES: Readonly<Partial<Record<string, string>>> = {
  '-': 'Minus',
  _: 'Minus',
  '=': 'Equal',
  '+': 'Equal',
  '[': 'BracketLeft',
  '{': 'BracketLeft',
  ']': 'BracketRight',
  '}': 'BracketRight',
  '\\': 'Backslash',
  '|': 'Backslash',
  ';': 'Semicolon',
  ':': 'Semicolon',
  "'": 'Quote',
  '"': 'Quote',
  ',': 'Comma',
  '<': 'Comma',
  '.': 'Period',
  '>': 'Period',
  '/': 'Slash',
  '?': 'Slash',
  '`': 'Backquote',
  '~': 'Backquote',
  ...Object.fromEntries(Array.from({ length: 10 }, (_, digit) => [String(digit), `Digit${digit}`]))
}

/**
 * The `KeyboardEvent.code` a shortcut should read for a key: what the keyboard layout types, not
 * the key's position on a US keyboard. Ctrl+Z on AZERTY presses the key at `KeyW` and types `z`,
 * so it is `KeyZ` here, as Dvorak's and QWERTZ's Z are, and AZERTY's minus, on the 6, is `Minus`.
 * A key that types no Latin letter or listed sign, on a Cyrillic or Greek layout or with Option
 * on a Mac, keeps its physical code, so those layouts still reach every shortcut. A sign typed
 * with AltGr, such as AZERTY's [ on Windows, keeps it too: AltGr reads as Ctrl+Alt there, and
 * typing a bracket must not run a Ctrl+Alt shortcut.
 */
export function shortcutCode(event: KeyboardEvent): string {
  if (LATIN_LETTER.test(event.key)) return `Key${event.key.toUpperCase()}`
  const sign = US_SIGN_CODES[event.key]
  return sign && !event.getModifierState('AltGraph') ? sign : event.code
}

/** Signs a US keyboard types without Shift; digits are left out, as AZERTY types them with it. */
const US_UNSHIFTED_SIGNS = new Set(['-', '=', '[', ']', '\\', ';', "'", ',', '.', '/', '`'])

/**
 * Whether Shift only served to type the sign: AZERTY types / with Shift on the colon key and
 * QWERTZ with Shift on the 7, where a US keyboard needs none. Such a press runs the shortcut of
 * the sign alone, so / asks the agent there too. With Ctrl, ⌘ or Alt held, Shift still counts.
 */
function shiftOnlyTypesSign(event: KeyboardEvent): boolean {
  return (
    event.getModifierState('Shift') &&
    US_UNSHIFTED_SIGNS.has(event.key) &&
    !['Control', 'Meta', 'Alt', 'AltGraph'].some((name) => event.getModifierState(name))
  )
}

/** The event as shortcuts should read it: the same event, with `code` following the layout. */
export function withLayoutCode(event: KeyboardEvent): KeyboardEvent {
  const code = shortcutCode(event)
  const dropShift = shiftOnlyTypesSign(event)
  if (code === event.code && !dropShift) return event
  return new Proxy(event, {
    get(target, property) {
      if (property === 'code') return code
      if (dropShift && property === 'shiftKey') return false
      if (dropShift && property === 'getModifierState')
        return (name: string) => name !== 'Shift' && target.getModifierState(name)
      const value: unknown = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    }
  })
}

/** A tinykeys handler whose `Key*` bindings follow the keyboard layout (`shortcutCode`). */
export function createLayoutKeybindingsHandler(
  bindings: KeyBindingMap
): (event: KeyboardEvent) => void {
  const handler = createKeybindingsHandler(bindings)
  return (event) => handler(withLayoutCode(event))
}

/** `tinykeys(target, bindings, { capture })`, with `Key*` bindings following the keyboard layout. */
export function layoutKeys(
  target: Window | HTMLElement,
  bindings: KeyBindingMap,
  options: { capture?: boolean } = {}
): () => void {
  const handler = createLayoutKeybindingsHandler(bindings)
  const listener = (event: Event) => {
    if (event instanceof KeyboardEvent) handler(event)
  }
  target.addEventListener('keydown', listener, options.capture)
  return () => target.removeEventListener('keydown', listener, options.capture)
}
