import { createKeybindingsHandler, type KeyBindingMap } from 'tinykeys'

const LATIN_LETTER = /^[a-z]$/i

/**
 * The `KeyboardEvent.code` a shortcut should read for a key: the letter the keyboard layout
 * types, not the key's position on a US keyboard. Ctrl+Z on AZERTY presses the key at `KeyW`
 * and types `z`, so it is `KeyZ` here, as Dvorak's and QWERTZ's Z are. A key that types no
 * Latin letter, on a Cyrillic or Greek layout or with Option on a Mac, keeps its physical code,
 * so those layouts still reach every shortcut.
 */
export function shortcutCode(event: KeyboardEvent): string {
  return LATIN_LETTER.test(event.key) ? `Key${event.key.toUpperCase()}` : event.code
}

/** The event as shortcuts should read it: the same event, with `code` following the layout. */
export function withLayoutCode(event: KeyboardEvent): KeyboardEvent {
  const code = shortcutCode(event)
  if (code === event.code) return event
  return new Proxy(event, {
    get(target, property) {
      if (property === 'code') return code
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
