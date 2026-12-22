import { shortcutPlatform, type ShortcutPlatform } from '@kalka/vue'

import type { ShortcutEntry } from '@/app/shell/keyboard/catalog'

/** A key of the drawn keyboard. Both Shifts are one key, since a shortcut takes either. */
export interface DrawnKey {
  /** What a press reports: a `KeyboardEvent.code`, or the modifier's name for either side. */
  id: string
  /** Its width in keys; an ordinary letter is 1. */
  width: number
}

const MODIFIER_OF_CODE: Readonly<Record<string, string>> = {
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Control',
  ControlRight: 'Control',
  AltLeft: 'Alt',
  AltRight: 'Alt',
  MetaLeft: 'Meta',
  MetaRight: 'Meta'
}

/** The drawn key a press belongs to. */
export function keyOfCode(code: string): string {
  return MODIFIER_OF_CODE[code] ?? code
}

const letters = (row: string): DrawnKey[] =>
  row.split('').map((letter) => ({ id: `Key${letter}`, width: 1 }))
const signs = (...ids: string[]): DrawnKey[] => ids.map((id) => ({ id, width: 1 }))
const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((digit) => `Digit${digit}`)
const ARROWS = ['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight']

const TOP_ROWS: DrawnKey[][] = [
  [
    { id: 'Escape', width: 1 },
    ...signs('Backquote', ...DIGITS, 'Minus', 'Equal'),
    { id: 'Backspace', width: 1.5 }
  ],
  [
    { id: 'Tab', width: 1.5 },
    ...letters('QWERTYUIOP'),
    ...signs('BracketLeft', 'BracketRight'),
    { id: 'Backslash', width: 2 }
  ],
  [
    { id: 'CapsLock', width: 1.8 },
    ...letters('ASDFGHJKL'),
    ...signs('Semicolon', 'Quote'),
    { id: 'Enter', width: 2.7 }
  ],
  [
    { id: 'Shift', width: 2.3 },
    ...letters('ZXCVBNM'),
    ...signs('Comma', 'Period', 'Slash'),
    { id: 'Shift', width: 3.2 }
  ]
]

const BOTTOM_ROW: Record<'mac' | 'other', DrawnKey[]> = {
  mac: [
    { id: 'Control', width: 1.4 },
    { id: 'Alt', width: 1.4 },
    { id: 'Meta', width: 1.6 },
    { id: 'Space', width: 5.7 },
    { id: 'Meta', width: 1.4 },
    ...signs(...ARROWS)
  ],
  other: [
    { id: 'Control', width: 1.7 },
    { id: 'Alt', width: 1.5 },
    { id: 'Space', width: 6.8 },
    { id: 'Control', width: 1.5 },
    ...signs(...ARROWS)
  ]
}

/** The keyboard's rows, each as wide as the others. */
export function keyboardRows(platform: ShortcutPlatform = shortcutPlatform()): DrawnKey[][] {
  return [...TOP_ROWS, BOTTOM_ROW[platform === 'mac' ? 'mac' : 'other']]
}

/** What each key types on this keyboard, by code, where the browser can tell. */
export type KeyLabels = ReadonlyMap<string, string>

/** The names of the keys that type nothing, or whose sign says more than what they type. */
const NAMED_KEYS: Readonly<Partial<Record<string, string>>> = {
  Escape: 'Esc',
  Backspace: '⌫',
  Tab: 'Tab',
  CapsLock: 'Caps',
  Enter: '↩',
  ArrowLeft: '←',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowRight: '→'
}

const US_SIGNS: Readonly<Partial<Record<string, string>>> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/'
}

/**
 * What is written on a key. A digit's key keeps its digit even where it types it with Shift, as
 * on AZERTY, since that is the key the person looks for.
 */
export function keyLabel(id: string, typed: KeyLabels): string {
  const named = NAMED_KEYS[id]
  if (named) return named
  if (id.startsWith('Digit')) return id.slice(5)
  const letter = typed.get(id)
  if (letter) return letter.toLocaleUpperCase()
  return US_SIGNS[id] ?? id.replace(/^Key/, '')
}

const MODIFIER_CAPS: Readonly<Partial<Record<string, string>>> = {
  '⌃': 'Control',
  '⌥': 'Alt',
  '⇧': 'Shift',
  '⌘': 'Meta',
  Ctrl: 'Control',
  Alt: 'Alt',
  Shift: 'Shift'
}

const WHOLE_CAPS: Readonly<Partial<Record<string, string[]>>> = {
  '0–9': DIGITS,
  '←↑→↓': ARROWS,
  // Shift with the key of /, which types ? on a US keyboard.
  '?': ['Slash']
}

/** The drawn keys that stand for one key of a shortcut, as the person's keyboard places them. */
export function keysOfCap(cap: string, typed: KeyLabels): string[] {
  const modifier = MODIFIER_CAPS[cap]
  if (modifier) return [modifier]
  const whole = WHOLE_CAPS[cap]
  if (whole) return whole
  if (/^\d$/.test(cap)) return [`Digit${cap}`]
  const named = Object.entries(NAMED_KEYS).find(([, name]) => name === cap)
  if (named) return [named[0]]
  const lower = cap.toLocaleLowerCase()
  for (const [code, sign] of typed) if (sign === lower) return [code]
  if (/^[A-Z]$/.test(cap)) return [`Key${cap}`]
  const sign = Object.entries(US_SIGNS).find(([, name]) => name === cap)
  return [sign?.[0] ?? cap]
}

/** The keys of each way to press a shortcut. */
export function shortcutKeys(entry: Pick<ShortcutEntry, 'keys'>, typed: KeyLabels): Set<string>[] {
  return entry.keys.map((caps) => new Set(caps.flatMap((cap) => keysOfCap(cap, typed))))
}

/** Chromium's keyboard map, which TypeScript's DOM types leave out. */
interface LayoutNavigator extends Partial<Navigator> {
  keyboard?: { getLayoutMap?: () => Promise<Iterable<[string, string]>> }
}

/** Reads what the keys of this computer type; empty where the browser does not say. */
export async function readKeyLabels(source: LayoutNavigator = navigator): Promise<KeyLabels> {
  try {
    return new Map(await source.keyboard?.getLayoutMap?.())
  } catch {
    // Refused inside a frame without the permission: the US keyboard is drawn instead.
    return new Map()
  }
}
