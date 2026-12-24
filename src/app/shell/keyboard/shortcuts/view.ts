import { shortcutPlatform } from '@kalka/vue'

import { promptAtSelection } from '@/app/ai/chat/prompt-bar'
import { annotateSelection } from '@/app/comments/annotations'
import { mayComment, toggleCommentPins, toggleCommentPlacing } from '@/app/comments/service'
import {
  commandShortcuts,
  menuKeys,
  menuShortcut,
  type ShortcutDefinition
} from '@/app/shell/keyboard/definition'
import { toggleShortcutsHelp } from '@/app/shell/keyboard/help'
import { joinOrToggleAgent } from '@/app/shell/keyboard/vector-shortcuts'

/** Zooms about the middle of the canvas, not of the window as the menu does. */
function zoomBy(delta: number): ShortcutDefinition['run'] {
  return ({ store }) => {
    const { x, y } = store.viewportCanvasCenter()
    store.applyZoom(delta, x, y)
  }
}
const zoomIn = zoomBy(-100)
const zoomOut = zoomBy(100)

/** What the canvas and the interface around it show, comments and the agent included. */
export function viewShortcuts(): ShortcutDefinition[] {
  return [
    menuShortcut('toggle-preview', { preview: true, viewing: true }),
    {
      id: 'keyboard-shortcuts',
      // Figma's ⌃⇧?, and ⌘/ which people try first.
      keys: ['Control+Shift+Slash', '$mod+Slash'],
      run: toggleShortcutsHelp,
      global: true,
      viewing: true
    },
    { id: 'ask-about-selection', keys: 'Slash', run: () => promptAtSelection() },
    {
      id: 'toggle-comment-mode',
      keys: 'KeyC',
      run: ({ store }) => {
        if (mayComment(store)) toggleCommentPlacing(store)
      },
      // Viewers of a server file comment, as in Figma, and so do people presenting a prototype.
      preview: true,
      viewing: true
    },
    {
      id: 'toggle-comment-pins',
      keys: 'Shift+KeyC',
      run: ({ store }) => toggleCommentPins(store),
      viewing: true
    },
    {
      // Figma's Annotation tool: annotates the selected layer and opens its note.
      id: 'annotate-selection',
      keys: 'Shift+KeyT',
      run: ({ store }) => void annotateSelection(store)
    },
    menuShortcut('view-rulers', { id: 'toggle-rulers', viewing: true }),
    menuShortcut('view-multiplayer-cursors', {
      id: 'toggle-multiplayer-cursors',
      keys: '$mod+Alt+Backslash',
      viewing: true
    }),
    // Same as in Figma. `Quote` is the key itself, because Shift changes the character it types.
    menuShortcut('view-pixel-grid', {
      id: 'toggle-pixel-grid',
      keys: 'Shift+Quote',
      viewing: true
    }),
    menuShortcut('view-layout-grids', {
      keys: ['Control+Shift+Digit4', ...(shortcutPlatform() === 'mac' ? ['Control+KeyG'] : [])],
      viewing: true
    }),
    menuShortcut('snap-pixel-grid', {
      id: 'toggle-pixel-grid-snap',
      keys: '$mod+Shift+Quote',
      viewing: true
    }),
    menuShortcut('toggle-ui', { viewing: true, whileEditingText: true }),
    menuShortcut('toggle-islands', {
      // Shift turns \ into |, so the key is matched by its position.
      keys: '$mod+Shift+Backslash',
      viewing: true,
      whileEditingText: true
    }),
    { id: 'toggle-ai', keys: '$mod+KeyJ', run: joinOrToggleAgent },
    {
      id: 'zoom-in',
      keys: [menuKeys('zoom-in'), '$mod+Shift+Equal'],
      run: zoomIn,
      global: true,
      viewing: true
    },
    { id: 'zoom-out', keys: menuKeys('zoom-out'), run: zoomOut, global: true, viewing: true },
    menuShortcut('zoom-next-frame', { viewing: true }),
    menuShortcut('zoom-previous-frame', { viewing: true }),
    menuShortcut('previous-page', { viewing: true }),
    menuShortcut('next-page', { viewing: true }),
    { id: 'zoom-in-unmodified', keys: 'Shift+Equal', run: zoomIn, viewing: true },
    { id: 'zoom-out-unmodified', keys: 'Minus', run: zoomOut, viewing: true },
    ...commandShortcuts('view.zoom100', 'view.zoomFit', 'view.zoomSelection')
  ]
}
