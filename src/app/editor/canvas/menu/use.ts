import { computed } from 'vue'

import {
  editorCommandMetadata,
  formatShortcut,
  useBriefMessages,
  useCommentsMessages,
  useEditorCommands,
  useMenuMessages,
  useMenuModel,
  usePrototypeMessages,
  useSelectionState,
  useVersionsMessages,
  type MenuActionNode,
  type MenuEntry
} from '@kalka/vue'

import { askAboutSelection } from '@/app/ai/chat/ask-selection'
import { promptAtSelection } from '@/app/ai/chat/prompt-bar'
import { screenOf } from '@/app/ai/versions/frames'
import { queueVersionJob, versionCount } from '@/app/ai/versions/requests'
import { annotateSelection } from '@/app/comments/annotations'
import { startCommentOn } from '@/app/comments/service'
import { useEditorStore } from '@/app/editor/active-store'
import { useCopyAsMenu } from '@/app/editor/canvas/menu/copy-as'
import { fillMenu } from '@/app/editor/canvas/menu/fill'
import { reviewTargetOf, toggleReady } from '@/app/editor/canvas/menu/review'
import { pasteClipboardToReplace } from '@/app/editor/clipboard/paste-to-replace'
import { executeClipboardCommand } from '@/app/editor/clipboard/system'
import { canMakeDesignSystem, makeDesignSystem } from '@/app/editor/design-system'
import { canVectorizeImageNode, vectorizeImageNode } from '@/app/editor/vectorize'
import { openFrameAutomations } from '@/app/frame-automations/settings'
import { notificationMessages, useNotificationMessages } from '@/app/i18n/notifications'
import { aiHidden } from '@/app/settings/preferences/store'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { toast } from '@/app/shell/ui'

const SEPARATOR: MenuEntry = { separator: true }

/** Listed at the top of the menu, beside the clipboard, so the commands' own rows leave them out. */
const TOP_COMMANDS = ['selection.duplicate', 'selection.delete'] as const

function isTopCommand(entry: MenuEntry): boolean {
  return !entry.separator && TOP_COMMANDS.some((id) => id === entry.id)
}

/**
 * The menu a right click opens on the canvas and on the layers, for what is selected: asking the
 * agent, the clipboard, notes for the team, then the editor's commands.
 */
export function useCanvasMenu() {
  const store = useEditorStore()
  const { selectedIds, hasSelection } = useSelectionState()
  const { commands } = useEditorCommands()
  const { canvasMenu } = useMenuModel()
  const copyAsMenu = useCopyAsMenu(store)
  const t = useMenuMessages()
  const comments = useCommentsMessages()
  const versions = useVersionsMessages()
  const samples = usePrototypeMessages()
  const briefs = useBriefMessages()
  const notifications = useNotificationMessages()

  /** Pastes where the menu was opened; a browser that keeps the clipboard closed says so. */
  async function clipboard(operation: 'copy' | 'cut' | 'paste') {
    const { cursorCanvasX: x, cursorCanvasY: y } = store.state
    const at = x == null || y == null ? undefined : { x, y }
    if (!(await executeClipboardCommand(store, operation, at)))
      toast.error(notificationMessages.get().clipboardAccessBlocked)
  }

  function agentRows(): MenuEntry[] {
    if (aiHidden.value || !hasSelection.value) return []
    const [first] = selectedIds.value
    const screen = screenOf(store.graph, first)
    const states: MenuEntry = {
      label: versions.value.makeStates,
      testId: 'context-make-states',
      action: () => screen && queueVersionJob({ kind: 'states', store, screenId: screen.id })
    }
    return [
      {
        label: comments.value.askAgent,
        testId: 'context-ask-agent',
        shortcut: '/',
        action: () => promptAtSelection()
      },
      {
        label: versions.value.makeThree,
        testId: 'context-make-versions',
        // The chat opens with the selection attached and three versions asked for.
        action: () => {
          versionCount.value = 3
          askAboutSelection()
        }
      },
      ...(screen ? [states] : []),
      SEPARATOR
    ]
  }

  function commandRow(id: (typeof TOP_COMMANDS)[number]): MenuActionNode {
    const { contextTestId, shortcut } = editorCommandMetadata(id)
    return {
      label: commands[id].label,
      testId: contextTestId,
      shortcut: formatShortcut(shortcut),
      disabled: !hasSelection.value,
      action: commands[id].run
    }
  }

  function clipboardRows(): MenuEntry[] {
    const disabled = !hasSelection.value
    return [
      {
        label: t.value.copy,
        testId: 'context-copy',
        shortcut: appMenuShortcutLabel('copy'),
        disabled,
        action: () => void clipboard('copy')
      },
      {
        label: t.value.cut,
        testId: 'context-cut',
        shortcut: appMenuShortcutLabel('cut'),
        disabled,
        action: () => void clipboard('cut')
      },
      {
        label: t.value.pasteHere,
        testId: 'context-paste',
        shortcut: appMenuShortcutLabel('paste'),
        action: () => void clipboard('paste')
      },
      {
        label: t.value.pasteToReplace,
        testId: 'context-paste-to-replace',
        disabled,
        action: () => void pasteClipboardToReplace(store)
      },
      ...TOP_COMMANDS.map(commandRow),
      SEPARATOR
    ]
  }

  /** The frame's handoff: a comment, a note for developers, and its review status. */
  function handoffRows(): MenuEntry[] {
    const disabled = !hasSelection.value
    const rows: MenuEntry[] = [
      {
        label: comments.value.commentOnLayer,
        testId: 'context-comment',
        shortcut: 'C',
        disabled,
        // On the first selected layer, at its top-right corner.
        action: () => {
          const [first] = selectedIds.value
          if (first) startCommentOn(store, first)
        }
      },
      {
        label: comments.value.annotate,
        testId: 'context-annotate',
        shortcut: formatShortcut('SHIFT+T'),
        disabled,
        action: () => annotateSelection(store)
      }
    ]
    const target = reviewTargetOf(store, selectedIds.value)
    if (target)
      rows.push(
        {
          label: target.ready ? comments.value.moveToDraft : comments.value.markReady,
          testId: 'context-frame-review',
          action: () => toggleReady(store, target)
        },
        {
          label: briefs.value.automationsMenu,
          testId: 'context-frame-automations',
          action: () => openFrameAutomations(target.id)
        }
      )
    return rows
  }

  /** Artboards, such as a site opened from its link, can be read into a design system. */
  function designSystemRows(): MenuEntry[] {
    const ids = [...selectedIds.value]
    if (!canMakeDesignSystem(store, ids)) return []
    return [
      {
        label: notifications.value.makeDesignSystem,
        testId: 'context-design-system',
        action: () => void makeDesignSystem(store, ids)
      }
    ]
  }

  function vectorizeRow(): MenuEntry {
    return {
      label: t.value.convertToVector,
      testId: 'context-vectorize',
      action: () => {
        const [first] = selectedIds.value
        if (first) void vectorizeImageNode(store, first)
      }
    }
  }

  /** The editor's own commands; turning an image into a vector joins their Convert submenu. */
  function commandRows(): MenuEntry[] {
    const rows = canvasMenu.value.filter((entry) => !isTopCommand(entry))
    if (!hasSelection.value) return rows
    const withVectorize = canVectorizeImageNode(store)
      ? rows.map((entry) =>
          !entry.separator && entry.testId === 'context-convert'
            ? { ...entry, sub: [...(entry.sub ?? []), SEPARATOR, vectorizeRow()] }
            : entry
        )
      : rows
    return [...withVectorize, SEPARATOR, copyAsMenu(t.value)]
  }

  return computed<MenuEntry[]>(() => {
    // Layers change in place: the version is what says the graph is to be read again.
    void store.state.sceneVersion
    return [
      ...agentRows(),
      ...clipboardRows(),
      ...handoffRows(),
      ...designSystemRows(),
      ...(hasSelection.value ? [fillMenu(store, samples.value)] : []),
      ...commandRows()
    ]
  })
}
