import { shortcutPlatform } from '@kalka/vue'

import {
  commandShortcuts,
  menuShortcut,
  type ShortcutDefinition
} from '@/app/shell/keyboard/definition'
import { toggleAutoLayout } from '@/app/shell/keyboard/selection'
import { textShortcutDefinitions } from '@/app/shell/keyboard/text-shortcuts'
import { vectorShortcutDefinitions } from '@/app/shell/keyboard/vector-shortcuts'

/**
 * Figma's Option+A, H, D, W, V and S. Matched by key position, as Option turns the letter into
 * another character on macOS.
 */
const ALIGNMENTS = {
  'align-left': 'Alt+KeyA',
  'align-center': 'Alt+KeyH',
  'align-right': 'Alt+KeyD',
  'align-top': 'Alt+KeyW',
  'align-middle': 'Alt+KeyV',
  'align-bottom': 'Alt+KeyS'
}

function hasNoModifier({ metaKey, ctrlKey, altKey, shiftKey }: KeyboardEvent): boolean {
  return !(metaKey || ctrlKey || altKey || shiftKey)
}

const DIGITS = Array.from({ length: 10 }, (_, digit) => String(digit))

/** What the selected layers are, how they look and where they stand. */
export function layerShortcuts(): ShortcutDefinition[] {
  return [
    ...commandShortcuts(
      'selection.createComponent',
      'selection.detachInstance',
      'selection.createComponentSet',
      'selection.toggleMask',
      'selection.flipHorizontal',
      'selection.flipVertical'
    ),
    ...commandShortcuts(
      'selection.ungroup',
      'selection.group',
      'selection.frameSelection',
      'selection.booleanUnion',
      'selection.booleanSubtract',
      'selection.booleanIntersect',
      'selection.booleanExclude',
      'selection.flatten',
      'selection.outlineStroke',
      'selection.distributeHorizontal',
      'selection.distributeVertical'
    ),
    // Its key is Control+Option+T, which Windows and Linux keep for themselves.
    ...(shortcutPlatform() === 'mac' ? commandShortcuts('selection.tidyUp') : []),
    ...Object.entries(ALIGNMENTS).map(([id, keys]) => menuShortcut(`arrange.${id}`, { id, keys })),
    ...textShortcutDefinitions(),
    ...vectorShortcutDefinitions(),
    { id: 'toggle-auto-layout', keys: 'Shift+KeyA', run: toggleAutoLayout },
    ...commandShortcuts(
      'selection.resizeToFit',
      'selection.swapFillAndStroke',
      'selection.removeFill',
      'selection.removeStroke'
    ),
    menuShortcut('collapse-layers', {
      // Option+L, by key position: Option turns the letter into another character on macOS.
      keys: 'Alt+KeyL',
      viewing: true
    }),
    ...commandShortcuts(
      'selection.bringForward',
      'selection.bringToFront',
      'selection.sendBackward',
      'selection.sendToBack'
    ),
    ...DIGITS.map((digit): ShortcutDefinition => ({
      id: `selection-opacity-${digit}`,
      keys: digit,
      run: ({ typeOpacity }, event) => {
        if (hasNoModifier(event)) typeOpacity(digit)
      },
      takesKey: hasNoModifier
    }))
  ]
}
