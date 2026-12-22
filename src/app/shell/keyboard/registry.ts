import type { ShortcutDefinition } from '@/app/shell/keyboard/definition'
import { documentShortcuts } from '@/app/shell/keyboard/shortcuts/document'
import { layerShortcuts } from '@/app/shell/keyboard/shortcuts/layers'
import { selectionShortcuts } from '@/app/shell/keyboard/shortcuts/selection'
import { viewShortcuts } from '@/app/shell/keyboard/shortcuts/view'

/**
 * Every key the editor binds outside the tools, nudging and the clipboard. The keyboard shortcuts
 * panel lists these, so a key added here shows there too.
 */
export function editorShortcutDefinitions(): ShortcutDefinition[] {
  return [...documentShortcuts(), ...viewShortcuts(), ...selectionShortcuts(), ...layerShortcuts()]
}
