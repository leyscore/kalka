<script setup lang="ts">
import { computed } from 'vue'

import { EDITOR_TOOLS } from '@kalka/core/editor'
import { ToolbarRoot, useViewportKind } from '@kalka/vue'

import { canvasPrompt } from '@/app/ai/chat/prompt-bar'
import { commentPlacing, mayComment } from '@/app/comments/service'
import { useEditorStore } from '@/app/editor/active-store'
import { aiHidden } from '@/app/settings/preferences/store'
import { islandsOn } from '@/app/shell/workspace/layout'
import BriefToolButton from '@/components/brief/BriefToolButton.vue'
import CommentToolButton from '@/components/comments/CommentToolButton.vue'
import InsertIconButton from '@/components/icon-picker/InsertIconButton.vue'
import CanvasPrompt from '@/components/prompt-bar/CanvasPrompt.vue'
import CompareToolButton from '@/components/review/CompareToolButton.vue'
import AskAIButton from '@/components/Toolbar/AskAIButton.vue'
import DesktopToolbar from '@/components/Toolbar/DesktopToolbar.vue'
import MobileToolbar from '@/components/Toolbar/MobileToolbar.vue'
import { isViewingTool } from '@/components/Toolbar/tools'

const store = useEditorStore()
const { isMobile } = useViewportKind()

/** Over the full-screen canvas, asking the agent takes the tools' place until it is sent. */
const asked = canvasPrompt()
const askingHere = computed(() => islandsOn.value && asked.value === store)

/**
 * A document open to view only keeps the tools that look: the move and hand tools, alone or in
 * their group. Inserting goes with the drawing tools; commenting stays, as viewers comment in
 * Figma, through the server's comment channel.
 */
const editable = computed(() => store.state.viewOnly !== true)
const tools = computed(() => (editable.value ? EDITOR_TOOLS : EDITOR_TOOLS.filter(isViewingTool)))
</script>

<template>
  <ToolbarRoot>
    <MobileToolbar v-if="isMobile" :tools="tools" :editable="editable">
      <InsertIconButton v-if="editable" mobile />
    </MobileToolbar>
    <CanvasPrompt v-else-if="askingHere" />
    <DesktopToolbar v-else :tools="tools" :tools-idle="commentPlacing(store)">
      <InsertIconButton v-if="editable" />
      <CommentToolButton v-if="mayComment(store)" />
      <CompareToolButton />
      <template v-if="editable && !aiHidden">
        <BriefToolButton />
        <AskAIButton />
      </template>
    </DesktopToolbar>
  </ToolbarRoot>
</template>
