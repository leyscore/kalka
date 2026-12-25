<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'
import { computed } from 'vue'
import IconDraw from '~icons/hugeicons/ai-drawing'
import IconImage from '~icons/hugeicons/ai-image'
import IconCompare from '~icons/hugeicons/git-compare'
import IconTimeline from '~icons/hugeicons/keyframes-double'
import IconMic from '~icons/hugeicons/mic-01'
import IconMore from '~icons/hugeicons/more-horizontal'
import IconSmilePlus from '~icons/hugeicons/smile-plus'

import {
  useBriefMessages,
  useEditorMessages,
  useMediaMessages,
  useMotionMessages,
  usePanelMessages
} from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { openGenerate } from '@/app/editor/generate/dialog'
import { aiHidden } from '@/app/settings/preferences/store'
import { openTimeline } from '@/app/timeline/session'
import BriefToolButton from '@/components/brief/BriefToolButton.vue'
import { useBriefTool } from '@/components/brief/useBriefTool'
import InsertIconButton from '@/components/icon-picker/InsertIconButton.vue'
import CompareToolButton from '@/components/review/CompareToolButton.vue'
import { useCompareTool } from '@/components/review/useCompareTool'
import type { ToolbarAction } from '@/components/Toolbar/actions'
import { useToolbarPopoverSide } from '@/components/Toolbar/edge'
import ToolButton from '@/components/Toolbar/ToolButton.vue'
import DropdownFrame from '@/components/ui/menu/DropdownFrame.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import Tip from '@/components/ui/overlay/Tip.vue'

/**
 * The tools used now and then, by name in one menu. One that is on shows its own button beside
 * the menu until it is off, so it is seen, and stopped where it always was.
 */
const store = useEditorStore()
const side = useToolbarPopoverSide()
const editor = useEditorMessages()
const panels = usePanelMessages()
const briefs = useBriefMessages()
const media = useMediaMessages()
const motion = useMotionMessages()
const compare = useCompareTool()
const brief = useBriefTool()

interface MoreTool extends ToolbarAction {
  id: string
}

function pickIcon() {
  store.state.iconPickerOpen = true
}

const items = computed((): MoreTool[] => [
  { id: 'insert-icon', icon: IconSmilePlus, label: panels.value.insertIcon, run: pickIcon },
  ...(aiHidden.value
    ? []
    : [
        {
          id: 'generate-image',
          icon: IconImage,
          label: media.value.generateImage,
          run: () => openGenerate('image')
        },
        {
          id: 'generate-svg',
          icon: IconDraw,
          label: media.value.generateSVG,
          run: () => openGenerate('svg')
        }
      ]),
  {
    id: 'timeline',
    icon: IconTimeline,
    label: motion.value.openTimeline,
    run: () => openTimeline(store)
  },
  { id: 'compare', icon: IconCompare, label: compare.label.value, run: compare.toggle },
  ...(aiHidden.value
    ? []
    : [{ id: 'brief', icon: IconMic, label: briefs.value.recordBrief, run: brief.toggle }])
])

/**
 * The tool picked waits for the menu to be gone: focus going back to the button would close what
 * the tool opens, such as the icon picker.
 */
let picked: MoreTool | undefined

function runPicked(event: Event) {
  if (!picked) return
  event.preventDefault()
  picked.run()
  picked = undefined
}

const classes = useMenuUI()
const row = menuItem({ justify: 'start' })
</script>

<template>
  <InsertIconButton v-if="store.state.iconPickerOpen" />
  <CompareToolButton v-if="compare.active.value" />
  <BriefToolButton v-if="brief.active.value" />
  <Tip :side="side" :label="editor.moreTools">
    <DropdownFrame :side="side" align="center" :panel-class="classes.content" @closed="runPicked">
      <template #trigger>
        <ToolButton data-test-id="toolbar-more" :icon="IconMore" :label="editor.moreTools" />
      </template>
      <DropdownMenuItem
        v-for="item in items"
        :key="item.id"
        :data-tool="item.id"
        :class="row"
        @select="picked = item"
      >
        <component :is="item.icon" aria-hidden="true" :class="classes.icon" />
        <span>{{ item.label }}</span>
      </DropdownMenuItem>
    </DropdownFrame>
  </Tip>
</template>
