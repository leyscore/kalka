import { nodeToXPath } from '@kalka/core/xpath'
import { layerCSS } from '@kalka/scene-graph/css-model'
import type { useMenuMessages, MenuEntry } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { pasteClipboardToReplace } from '@/app/editor/clipboard/paste-on-selection'
import { copyLayersAsPNG } from '@/app/editor/clipboard/png'
import {
  copySelectionProperties,
  pasteClipboardProperties
} from '@/app/editor/clipboard/properties'
import { createTextClipboard } from '@/app/editor/clipboard/text'
import { notificationMessages } from '@/app/i18n/notifications'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'

type MenuMessages = ReturnType<typeof useMenuMessages>['value']

/** Figma's Copy as CSS: each selected layer's CSS, under a comment naming it. */
function selectionCSS({ graph }: EditorStore, ids: readonly string[]): string {
  const rules = ids.flatMap((id) => {
    const node = graph.getNode(id)
    if (!node) return []
    const parent = node.parentId ? graph.getNode(node.parentId) : undefined
    const declarations = Object.entries(layerCSS(node, parent)).map(
      ([property, value]) => `${property}: ${value};`
    )
    return [[`/* ${node.name.replaceAll('*/', '* /')} */`, ...declarations].join('\n')]
  })
  return rules.join('\n\n')
}

function selectionXPaths({ graph }: EditorStore, ids: readonly string[]): string[] {
  return ids.map((id) => nodeToXPath(graph, id)).filter((path) => path !== null)
}

/** Figma's Copy/Paste as submenu: pasting over the selection, it in other formats, its properties. */
export function useCopyAsMenu(store: EditorStore) {
  const copyText = createTextClipboard()

  /** Copies what the selection reads as in one format; a format it has nothing in copies nothing. */
  async function copy(read: (ids: string[]) => string | null, format: string) {
    const text = read([...store.state.selectedIds])
    if (text) await copyText(text, format)
  }

  /** Copies one line for each selected layer, saying whether it was one or several. */
  async function copyEach(items: string[], separator: string, one: string, several: string) {
    if (items.length > 0) await copyText(items.join(separator), items.length > 1 ? several : one)
  }

  function copyIds() {
    const { nodeID, nodeIDs } = notificationMessages.get()
    return copyEach([...store.state.selectedIds], ', ', nodeID, nodeIDs)
  }

  function copyXPaths() {
    const { xPath, xPaths } = notificationMessages.get()
    return copyEach(selectionXPaths(store, [...store.state.selectedIds]), '\n', xPath, xPaths)
  }

  return (t: MenuMessages): MenuEntry => ({
    label: t.copyPasteAs,
    testId: 'context-copy-paste-as',
    sub: [
      {
        label: t.pasteToReplace,
        testId: 'context-paste-to-replace',
        action: () => void pasteClipboardToReplace(store)
      },
      { separator: true },
      {
        label: t.copyAsText,
        action: () => void copy(store.copySelectionAsText, 'text')
      },
      {
        label: t.copyAsCSS,
        testId: 'context-copy-as-css',
        action: () => void copy((ids) => selectionCSS(store, ids), 'CSS')
      },
      {
        label: t.copyAsSVG,
        testId: 'context-copy-as-svg',
        action: () => void copy(store.copySelectionAsSVG, 'SVG')
      },
      {
        label: t.copyAsPNG,
        shortcut: appMenuShortcutLabel('copy-as-png'),
        action: () => void copyLayersAsPNG(store, [...store.state.selectedIds])
      },
      {
        label: t.copyAsJSX,
        testId: 'context-copy-as-jsx',
        action: () => void copy(store.copySelectionAsJSX, 'JSX')
      },
      { label: t.copyNodeId, action: () => void copyIds() },
      { label: t.copyXPath, action: () => void copyXPaths() },
      { separator: true },
      {
        label: t.copyProperties,
        testId: 'context-copy-properties',
        shortcut: appMenuShortcutLabel('copy-properties'),
        action: () => void copySelectionProperties(store)
      },
      {
        label: t.pasteProperties,
        testId: 'context-paste-properties',
        shortcut: appMenuShortcutLabel('paste-properties'),
        action: () => void pasteClipboardProperties(store)
      }
    ]
  })
}
