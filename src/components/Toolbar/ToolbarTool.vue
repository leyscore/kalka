<script setup lang="ts">
import { computed } from 'vue'

import type { EditorToolDef } from '@kalka/core/editor'
import {
  getToolbarToolSelection,
  isToolbarToolActive,
  toolbarToolTestId,
  useToolbar,
  type Tool
} from '@kalka/vue'

import { stopCommentPlacing } from '@/app/comments/service'
import { useEditorStore } from '@/app/editor/active-store'
import { toolIcons } from '@/app/editor/icons/tools'
import ToolButton from '@/components/Toolbar/ToolButton.vue'
import ToolFlyout from '@/components/Toolbar/ToolFlyout.vue'
import { useToolNames } from '@/components/Toolbar/tools'

/** A drawing tool on the toolbar: its button, with a menu beside it when it stands for several. */
const {
  tool,
  mobile = false,
  idle = false
} = defineProps<{
  tool: EditorToolDef
  mobile?: boolean
  /** A mode outside the tools, such as comments, holds the toolbar, so no tool shows pressed. */
  idle?: boolean
}>()

const store = useEditorStore()
const { activeTool, flyoutSelections, setTool } = useToolbar()
const nameOf = useToolNames()

/** The tool the button gives: the one last chosen in its menu. */
const shown = computed(() => getToolbarToolSelection(tool, activeTool.value, flyoutSelections))
const button = computed(() => ({
  'data-test-id': toolbarToolTestId(shown.value, mobile),
  icon: toolIcons[shown.value],
  label: nameOf.value(shown.value),
  active: !idle && isToolbarToolActive(tool, activeTool.value),
  mobile
}))

/** Picking a tool leaves comment mode, even the tool already picked under it. */
function pick(picked: Tool) {
  stopCommentPlacing(store)
  setTool(picked)
}
</script>

<template>
  <ToolFlyout v-if="tool.flyout" :tool="tool" :selected="shown" :mobile="mobile" @select="pick">
    <ToolButton v-bind="button" @click="pick(shown)" />
  </ToolFlyout>
  <ToolButton v-else v-bind="button" @click="pick(shown)" />
</template>
