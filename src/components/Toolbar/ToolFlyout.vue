<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItemIndicator,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuTrigger,
  ToolbarButton
} from 'reka-ui'
import { tv } from 'tailwind-variants'

import type { EditorToolDef } from '@kalka/core/editor'
import {
  toolbarFlyoutItemTestId,
  toolbarFlyoutTestId,
  useEditorMessages,
  vTestId,
  type Tool
} from '@kalka/vue'

import { toolIcons } from '@/app/editor/icons/tools'
import { useToolbarPopoverSide } from '@/components/Toolbar/edge'
import { toolKey, useToolNames } from '@/components/Toolbar/tools'
import AppShortcutText from '@/components/ui/menu/AppShortcutText.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/toolbar'

/** A tool's button, given in the slot, and the arrow that opens the other tools of its group. */
const { tool, mobile = false } = defineProps<{
  tool: EditorToolDef
  /** The tool of the group in use, ticked in the menu. */
  selected: Tool
  mobile?: boolean
}>()
const emit = defineEmits<{ select: [tool: Tool] }>()

const side = useToolbarPopoverSide()
const messages = useEditorMessages()
const nameOf = useToolNames()
const toolbar = tv(theme)
const classes = useSlotClasses(
  () => toolbar({ mobile }),
  () => undefined
)
const menuClasses = useMenuUI({ content: toolbar().flyoutContent() })
const rowClass = menuItem({ justify: 'start' })
</script>

<template>
  <div :class="classes.flyoutGroup">
    <slot />
    <DropdownMenuRoot>
      <DropdownMenuTrigger as-child>
        <ToolbarButton
          v-test-id="toolbarFlyoutTestId(tool.key, mobile)"
          :aria-label="messages.toolOptions({ tool: nameOf(tool.key) })"
          :data-mobile="mobile || undefined"
          :class="classes.flyoutTrigger"
        >
          <icon-hugeicons-chevron-down :class="classes.flyoutTriggerIcon" />
        </ToolbarButton>
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent
          align="start"
          :side="side"
          :side-offset="8"
          :class="menuClasses.content"
        >
          <DropdownMenuRadioGroup :model-value="selected">
            <DropdownMenuRadioItem
              v-for="option in tool.flyout"
              :key="option"
              v-test-id="toolbarFlyoutItemTestId(option, mobile)"
              :value="option"
              :data-active="option === selected || undefined"
              :class="rowClass"
              @select="emit('select', option)"
            >
              <span
                aria-hidden="true"
                data-slot="flyout-item-indicator"
                :class="classes.flyoutItemIndicator"
              >
                <DropdownMenuItemIndicator>
                  <icon-hugeicons-check class="size-3.5" />
                </DropdownMenuItemIndicator>
              </span>
              <component :is="toolIcons[option]" :class="classes.flyoutItemIcon" />
              <span :class="classes.flyoutItemLabel">{{ nameOf(option) }}</span>
              <AppShortcutText v-if="!mobile && toolKey(option)">{{
                toolKey(option)
              }}</AppShortcutText>
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenuRoot>
  </div>
</template>
