<script setup lang="ts">
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
  ContextMenuPortal
} from 'reka-ui'
import { computed } from 'vue'
import IconChevronRight from '~icons/hugeicons/chevron-right'

import { devStatusTargetsOf, frameReview, setFrameReady } from '@kalka/scene-graph'
import {
  vTestId,
  useEditorCommands,
  useCommentsMessages,
  useI18n,
  useMenuModel,
  usePrototypeMessages,
  useSelectionState,
  useVersionsMessages,
  useBriefMessages,
  editorCommandMetadata,
  formatShortcut
} from '@kalka/vue'
import type { EditorCommandId } from '@kalka/vue'

import { askAboutSelection } from '@/app/ai/chat/ask-selection'
import { promptAtSelection } from '@/app/ai/chat/prompt-bar'
import { screenOf } from '@/app/ai/versions/frames'
import { queueVersionJob, versionCount } from '@/app/ai/versions/requests'
import { annotateSelection } from '@/app/comments/annotations'
import { editHandoff } from '@/app/comments/handoff-undo'
import { currentPersonName, startCommentOn } from '@/app/comments/service'
import { useEditorStore } from '@/app/editor/active-store'
import { createCanvasMenuActions } from '@/app/editor/canvas/menu/actions'
import { useCanvasContextMenu } from '@/app/editor/canvas/menu/context'
import { canvasMenuItemClass, canvasMenuShortcutClass } from '@/app/editor/canvas/menu/model'
import { canMakeDesignSystem, makeDesignSystem } from '@/app/editor/design-system'
import { openDataFillDialog } from '@/app/editor/sample-data/data'
import { fillSelectionFromBrief, fillSelectionWithExamples } from '@/app/editor/sample-data/fill'
import { runFrameAutomations } from '@/app/frame-automations/run'
import { openFrameAutomations } from '@/app/frame-automations/settings'
import { useNotificationMessages } from '@/app/i18n/notifications'
import { aiHidden } from '@/app/settings/preferences/store'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import AppShortcutText from '@/components/ui/menu/AppShortcutText.vue'
import { menu, useMenuUI } from '@/components/ui/menu/menu'

const store = useEditorStore()

const { editor, selectedIds, hasSelection } = useSelectionState()
const { getCommand } = useEditorCommands()
const { canvasMenu } = useMenuModel()
const { menu: t } = useI18n()

const canvasMenuActions = createCanvasMenuActions(store, selectedIds)
const { execCommand } = canvasMenuActions
const contextMenu = useCanvasContextMenu(canvasMenu, hasSelection, editor, canvasMenuActions, t)

const selectedGuide = computed(() => store.state.guides.selected)
const commentMessages = useCommentsMessages()
const notifications = useNotificationMessages()

/** Artboards, such as a site opened from its link, can be read into a design system. */
const designSystemSource = computed(() => {
  void store.state.sceneVersion
  const ids = [...selectedIds.value]
  return canMakeDesignSystem(store, ids) ? ids : null
})

function makeSystem() {
  const ids = designSystemSource.value
  if (ids) void makeDesignSystem(store, ids)
}

const prototypeMessages = usePrototypeMessages()
const versionMessages = useVersionsMessages()
const briefMessages = useBriefMessages()

/** Versions of the selection: the chat opens with it attached and three versions asked for. */
function makeVersions() {
  versionCount.value = 3
  askAboutSelection()
}

/** The screen the selection is in, whose states can be made. */
const statesScreen = computed(() => {
  void store.state.sceneVersion
  const [first] = selectedIds.value
  return first ? screenOf(store.graph, first) : undefined
})

function makeStates() {
  const screen = statesScreen.value
  if (screen) queueVersionJob({ kind: 'states', store, screenId: screen.id })
}

/**
 * The frame or section holding the selection, the nearest one that can take a dev status, which
 * can be marked ready for development.
 */
const reviewTarget = computed(() => {
  void store.state.sceneVersion
  const [first] = selectedIds.value
  const frame = first ? devStatusTargetsOf(store.graph, first)[0] : undefined
  if (
    !frame ||
    [...selectedIds.value].some((id) => devStatusTargetsOf(store.graph, id)[0] !== frame)
  )
    return null
  return { id: frame, ready: frameReview(store.graph, frame)?.status === 'ready' }
})

function toggleReady() {
  const target = reviewTarget.value
  if (!target) return
  editHandoff(store, 'Change dev status', () =>
    setFrameReady(store.graph, target.id, target.ready ? null : currentPersonName())
  )
  if (!target.ready) runFrameAutomations(store, target.id)
}

/** Opens a new comment on the first selected layer, at its top-right corner. */
function commentOnSelection() {
  const [id] = selectedIds.value
  if (id) startCommentOn(store, id)
}

function removeSelectedGuide() {
  const guide = selectedGuide.value
  if (!guide) return
  store.removeGuide(guide.ownerId, guide.guideId)
  store.setSelectedGuide(null)
}

const menuCls = useMenuUI({
  content: 'min-w-56 max-w-80',
  separator: 'my-1'
})
const componentMenu = menu({ tone: 'component' })

const cls = {
  menu: menuCls.content,
  submenu: menuCls.content.replace('min-w-56', 'min-w-0 w-max'),
  item: menuCls.item,
  component: componentMenu.item(),
  sep: menuCls.separator
}

function contextCommandTestId(id: EditorCommandId | undefined): string | undefined {
  return id ? editorCommandMetadata(id).contextTestId : undefined
}
</script>

<template>
  <!-- Closing hands focus back to the canvas; when that lands just after a quick reopen, it
       must not close the new menu. Clicks outside and Escape still close it. -->
  <ContextMenuContent
    :collision-padding="8"
    :class="cls.menu"
    :side-offset="2"
    align="start"
    @close-auto-focus.prevent
  >
    <template v-if="selectedGuide">
      <ContextMenuItem data-property="guide" :class="cls.item" @select="removeSelectedGuide">
        <span>{{ t.removeGuide }}</span>
      </ContextMenuItem>
    </template>
    <template v-else>
      <template v-if="!aiHidden && hasSelection">
        <ContextMenuItem
          data-test-id="context-ask-agent"
          :class="cls.item"
          @select="promptAtSelection()"
        >
          <span>{{ commentMessages.askAgent }}</span
          ><AppShortcutText>/</AppShortcutText>
        </ContextMenuItem>
        <ContextMenuItem
          data-test-id="context-make-versions"
          :class="cls.item"
          @select="makeVersions"
        >
          <span>{{ versionMessages.makeThree }}</span>
        </ContextMenuItem>
        <ContextMenuItem
          v-if="statesScreen"
          data-test-id="context-make-states"
          :class="cls.item"
          @select="makeStates"
        >
          <span>{{ versionMessages.makeStates }}</span>
        </ContextMenuItem>
        <ContextMenuSeparator :class="cls.sep" />
      </template>
      <ContextMenuItem
        data-test-id="context-copy"
        :class="cls.item"
        :disabled="!hasSelection"
        @select="execCommand('copy')"
      >
        <span>{{ t.copy }}</span
        ><AppShortcutText>{{ appMenuShortcutLabel('copy') }}</AppShortcutText>
      </ContextMenuItem>
      <ContextMenuItem
        data-test-id="context-cut"
        :class="cls.item"
        :disabled="!hasSelection"
        @select="execCommand('cut')"
      >
        <span>{{ t.cut }}</span
        ><AppShortcutText>{{ appMenuShortcutLabel('cut') }}</AppShortcutText>
      </ContextMenuItem>
      <ContextMenuItem
        data-test-id="context-paste"
        :class="cls.item"
        @select="execCommand('paste')"
      >
        <span>{{ t.pasteHere }}</span
        ><AppShortcutText>{{ appMenuShortcutLabel('paste') }}</AppShortcutText>
      </ContextMenuItem>
      <ContextMenuItem
        data-test-id="context-paste-to-replace"
        :class="cls.item"
        :disabled="!hasSelection"
        @select="canvasMenuActions.pasteToReplace"
      >
        <span>{{ t.pasteToReplace }}</span>
      </ContextMenuItem>
      <ContextMenuItem
        data-test-id="context-duplicate"
        :class="cls.item"
        :disabled="!hasSelection"
        @select="getCommand('selection.duplicate').run()"
      >
        <span>{{ getCommand('selection.duplicate').label }}</span
        ><AppShortcutText>{{
          formatShortcut(editorCommandMetadata('selection.duplicate').shortcut)
        }}</AppShortcutText>
      </ContextMenuItem>
      <ContextMenuItem
        data-test-id="context-delete"
        :class="cls.item"
        :disabled="!hasSelection"
        @select="getCommand('selection.delete').run()"
      >
        <span>{{ getCommand('selection.delete').label }}</span
        ><AppShortcutText>{{ editorCommandMetadata('selection.delete').shortcut }}</AppShortcutText>
      </ContextMenuItem>
      <ContextMenuSeparator :class="cls.sep" />
      <ContextMenuItem
        data-test-id="context-comment"
        :class="cls.item"
        :disabled="!hasSelection"
        @select="commentOnSelection"
      >
        <span>{{ commentMessages.commentOnLayer }}</span
        ><AppShortcutText>C</AppShortcutText>
      </ContextMenuItem>
      <ContextMenuItem
        data-test-id="context-annotate"
        :class="cls.item"
        :disabled="!hasSelection"
        @select="annotateSelection(store)"
      >
        <span>{{ commentMessages.annotate }}</span
        ><AppShortcutText>{{ formatShortcut('SHIFT+T') }}</AppShortcutText>
      </ContextMenuItem>
      <ContextMenuItem
        v-if="reviewTarget"
        data-test-id="context-frame-review"
        :class="cls.item"
        @select="toggleReady"
      >
        <span>{{
          reviewTarget.ready ? commentMessages.moveToDraft : commentMessages.markReady
        }}</span>
      </ContextMenuItem>
      <ContextMenuItem
        v-if="reviewTarget"
        data-test-id="context-frame-automations"
        :class="cls.item"
        @select="openFrameAutomations(reviewTarget.id)"
      >
        <span>{{ briefMessages.automationsMenu }}</span>
      </ContextMenuItem>
      <ContextMenuItem
        v-if="designSystemSource"
        data-test-id="context-design-system"
        :class="cls.item"
        @select="makeSystem"
      >
        <span>{{ notifications.makeDesignSystem }}</span>
      </ContextMenuItem>
      <ContextMenuSub v-if="hasSelection">
        <ContextMenuSubTrigger data-test-id="context-fill-examples" :class="cls.item">
          <span class="min-w-0 flex-1 truncate">{{ prototypeMessages.fillWithExamples }}</span>
          <IconChevronRight class="size-3.5 text-muted" />
        </ContextMenuSubTrigger>
        <ContextMenuPortal>
          <ContextMenuSubContent :collision-padding="8" :class="cls.submenu">
            <ContextMenuItem
              data-test-id="context-fill-realistic"
              :class="cls.item"
              @select="fillSelectionWithExamples(store, 'realistic')"
            >
              <span>{{ prototypeMessages.fillRealistic }}</span>
            </ContextMenuItem>
            <ContextMenuItem
              data-test-id="context-fill-hard"
              :class="cls.item"
              @select="fillSelectionWithExamples(store, 'hard')"
            >
              <span>{{ prototypeMessages.fillHard }}</span>
            </ContextMenuItem>
            <ContextMenuItem
              data-test-id="context-fill-empty"
              :class="cls.item"
              @select="fillSelectionWithExamples(store, 'empty')"
            >
              <span>{{ prototypeMessages.fillEmpty }}</span>
            </ContextMenuItem>
            <ContextMenuSeparator :class="cls.sep" />
            <ContextMenuItem
              data-test-id="context-fill-data"
              :class="cls.item"
              @select="openDataFillDialog(store)"
            >
              <span>{{ prototypeMessages.fillWithData }}</span>
            </ContextMenuItem>
            <template v-if="!aiHidden">
              <ContextMenuSeparator :class="cls.sep" />
              <ContextMenuItem
                data-test-id="context-fill-brief"
                :class="cls.item"
                @select="fillSelectionFromBrief(store)"
              >
                <span>{{ prototypeMessages.fillFromBrief }}</span>
              </ContextMenuItem>
            </template>
          </ContextMenuSubContent>
        </ContextMenuPortal>
      </ContextMenuSub>

      <template v-for="(item, i) in contextMenu" :key="`menu-${i}`">
        <ContextMenuSeparator v-if="item.separator" :class="cls.sep" />
        <ContextMenuSub v-else-if="item.sub">
          <ContextMenuSubTrigger v-test-id="item.testId" :class="cls.item">
            <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
            <IconChevronRight class="size-3.5 text-muted" />
          </ContextMenuSubTrigger>
          <ContextMenuPortal>
            <ContextMenuSubContent :collision-padding="8" :class="cls.submenu">
              <template v-for="(sub, j) in item.sub" :key="j">
                <ContextMenuSeparator v-if="sub.separator" :class="cls.sep" />
                <ContextMenuItem
                  v-else
                  v-test-id="sub.testId ?? contextCommandTestId(sub.id)"
                  :class="cls.item"
                  :disabled="sub.disabled"
                  @select="sub.action?.()"
                >
                  <span class="min-w-0 flex-1 truncate">{{ sub.label }}</span>
                  <AppShortcutText v-if="sub.shortcut">{{ sub.shortcut }}</AppShortcutText>
                </ContextMenuItem>
              </template>
            </ContextMenuSubContent>
          </ContextMenuPortal>
        </ContextMenuSub>
        <ContextMenuItem
          v-else
          v-test-id="item.testId ?? contextCommandTestId(item.id)"
          :class="canvasMenuItemClass(item.label, cls)"
          :disabled="item.disabled"
          @select="item.action?.()"
        >
          <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
          <span
            v-if="item.shortcut"
            class="text-[11px]"
            :class="canvasMenuShortcutClass(item.label)"
            >{{ item.shortcut }}</span
          >
        </ContextMenuItem>
      </template>
    </template>
  </ContextMenuContent>
</template>
