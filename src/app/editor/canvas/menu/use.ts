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

import { askForVersions, promptAtSelection } from '@/app/ai/chat/prompt-bar'
import { screenOf } from '@/app/ai/versions/frames'
import { queueVersionJob } from '@/app/ai/versions/requests'
import { annotateSelection } from '@/app/comments/annotations'
import { startCommentOn } from '@/app/comments/service'
import { useEditorStore } from '@/app/editor/active-store'
import { useCopyAsMenu } from '@/app/editor/canvas/menu/copy-as'
import { fillMenu } from '@/app/editor/canvas/menu/fill'
import {
  CLIPBOARD_ICONS,
  COMMAND_ICONS,
  IconAsk,
  IconComment
} from '@/app/editor/canvas/menu/icons'
import { reviewTargetOf, toggleReady } from '@/app/editor/canvas/menu/review'
import { joinGroups, SEPARATOR } from '@/app/editor/canvas/menu/separators'
import { executeClipboardCommand } from '@/app/editor/clipboard/system'
import { canMakeDesignSystem, makeDesignSystem } from '@/app/editor/design-system'
import { canVectorizeImageNode, vectorizeImageNode } from '@/app/editor/vectorize'
import { openFrameAutomations } from '@/app/frame-automations/settings'
import { notificationMessages, useNotificationMessages } from '@/app/i18n/notifications'
import { aiHidden } from '@/app/settings/preferences/store'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { toast } from '@/app/shell/ui'

/** Listed at the top of the menu, beside the clipboard, so the commands' own rows leave them out. */
const TOP_COMMANDS = ['selection.duplicate', 'selection.delete'] as const

function isTopCommand(entry: MenuEntry): boolean {
  return !entry.separator && TOP_COMMANDS.some((id) => id === entry.id)
}

/**
 * The menu a right click opens on the canvas and on the layers, for what is selected: asking the
 * agent, the clipboard, the editor's commands, then notes for the team. What is used less waits
 * in a submenu beside what it belongs with.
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

  /** What the agent can do with the selection, the plain request first. */
  function agentRows(): MenuEntry[] {
    if (!hasSelection.value) return []
    // Sample content and the design system need no agent: without one they stand on their own.
    const everyone = [fillMenu(store, samples.value), ...designSystemRows()]
    if (aiHidden.value) return [...everyone, ...automationRows(), SEPARATOR]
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
        icon: IconAsk,
        shortcut: '/',
        action: () => promptAtSelection()
      },
      {
        label: t.value.withAI,
        testId: 'context-with-ai',
        sub: [
          {
            label: versions.value.makeThree,
            testId: 'context-make-versions',
            // The chat opens with the selection attached and three versions asked for.
            action: () => {
              askForVersions(3)
            }
          },
          ...(screen ? [states] : []),
          ...everyone,
          ...automationRows()
        ]
      },
      SEPARATOR
    ]
  }

  function commandRow(id: (typeof TOP_COMMANDS)[number]): MenuActionNode {
    const { contextTestId, shortcut } = editorCommandMetadata(id)
    return {
      label: commands[id].label,
      testId: contextTestId,
      icon: COMMAND_ICONS[id],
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
        icon: CLIPBOARD_ICONS.copy,
        shortcut: appMenuShortcutLabel('copy'),
        disabled,
        action: () => void clipboard('copy')
      },
      {
        label: t.value.cut,
        testId: 'context-cut',
        icon: CLIPBOARD_ICONS.cut,
        shortcut: appMenuShortcutLabel('cut'),
        disabled,
        action: () => void clipboard('cut')
      },
      {
        label: t.value.pasteHere,
        testId: 'context-paste',
        icon: CLIPBOARD_ICONS.paste,
        shortcut: appMenuShortcutLabel('paste'),
        action: () => void clipboard('paste')
      },
      ...(disabled ? [] : [copyAsMenu(t.value)]),
      ...TOP_COMMANDS.map(commandRow),
      SEPARATOR
    ]
  }

  /** A comment on the layer, and what developers are told: a note, the frame's review status. */
  function handoffRows(): MenuEntry[] {
    if (!hasSelection.value) return []
    const target = reviewTargetOf(store, selectedIds.value)
    const review: MenuEntry[] = target
      ? [
          {
            label: target.ready ? comments.value.moveToDraft : comments.value.markReady,
            testId: 'context-frame-review',
            action: () => toggleReady(store, target)
          }
        ]
      : []
    return [
      SEPARATOR,
      {
        label: comments.value.commentOnLayer,
        testId: 'context-comment',
        icon: IconComment,
        shortcut: 'C',
        // On the first selected layer, at its top-right corner.
        action: () => {
          const [first] = selectedIds.value
          if (first) startCommentOn(store, first)
        }
      },
      {
        label: t.value.forDev,
        testId: 'context-for-dev',
        sub: [
          {
            label: comments.value.annotate,
            testId: 'context-annotate',
            shortcut: formatShortcut('SHIFT+T'),
            action: () => annotateSelection(store)
          },
          ...review
        ]
      }
    ]
  }

  /** What agents do by themselves once the frame is ready. */
  function automationRows(): MenuEntry[] {
    const target = reviewTargetOf(store, selectedIds.value)
    if (!target) return []
    return [
      {
        label: briefs.value.automationsMenu,
        testId: 'context-frame-automations',
        action: () => openFrameAutomations(target.id)
      }
    ]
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

  /** The editor's own commands; turning an image into a vector joins the other conversions. */
  function commandRows(): MenuEntry[] {
    const vectorize = canVectorizeImageNode(store) ? [SEPARATOR, vectorizeRow()] : []
    return canvasMenu.value
      .filter((entry) => !isTopCommand(entry))
      .map((entry) => {
        if (entry.separator) return entry
        if (entry.testId === 'context-arrange')
          return { ...entry, sub: [...(entry.sub ?? []), ...vectorize] }
        return { ...entry, icon: entry.id && COMMAND_ICONS[entry.id] }
      })
  }

  return computed<MenuEntry[]>(() => {
    // Layers change in place: the version is what says the graph is to be read again.
    void store.state.sceneVersion
    return joinGroups([...agentRows(), ...clipboardRows(), ...commandRows(), ...handoffRows()])
  })
}
