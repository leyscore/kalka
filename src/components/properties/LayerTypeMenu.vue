<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from 'reka-ui'
import type { Component } from 'vue'
import IconCheck from '~icons/hugeicons/check'
import IconChevronDown from '~icons/hugeicons/chevron-down'

import { layerTypeOptions, type LayerType } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'
import { useI18n, useRetainedPopup } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { IconFrame, IconGroup, IconSection } from '@/app/editor/icons/layers'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import Tip from '@/components/ui/overlay/Tip.vue'

// Figma's layer type menu: a frame, a group, and a section switch to one another in place.
const { node, icon } = defineProps<{ node: SceneNode; icon: Component | undefined }>()

const store = useEditorStore()
const { panels, tools } = useI18n()
const { open: popupOpen, portalActive } = useRetainedPopup()

const types = [
  { type: 'SECTION', icon: IconSection, label: () => tools.value.section },
  { type: 'FRAME', icon: IconFrame, label: () => panels.value.frame },
  { type: 'GROUP', icon: IconGroup, label: () => panels.value.group }
] as const

// Read when the menu renders, so it reflects where the layer sits now.
const disabled = (type: LayerType) => !layerTypeOptions(store.graph, node)[type]

const menuCls = useMenuUI({ content: 'min-w-36' })
const itemCls = menuItem({ justify: 'between' })
</script>

<template>
  <DropdownMenuRoot v-model:open="popupOpen">
    <Tip :label="panels.layerType">
      <DropdownMenuTrigger as-child>
        <button
          :aria-label="panels.layerType"
          class="-mx-1 -my-1.5 flex h-6 items-center gap-0.5 rounded-md px-1 text-muted hover:bg-hover hover:text-surface data-[state=open]:bg-active data-[state=open]:text-surface"
        >
          <component :is="icon" class="size-3.5" />
          <IconChevronDown class="size-3" />
        </button>
      </DropdownMenuTrigger>
    </Tip>
    <DropdownMenuPortal v-if="portalActive">
      <DropdownMenuContent align="start" side="bottom" :side-offset="4" :class="menuCls.content">
        <DropdownMenuItem
          v-for="item in types"
          :key="item.type"
          :class="itemCls"
          :disabled="disabled(item.type)"
          @select="item.type !== node.type && store.convertLayerType(node.id, item.type)"
        >
          <div class="flex min-w-0 items-center gap-2">
            <component :is="item.icon" class="size-3.5 shrink-0 text-muted" />
            <span>{{ item.label() }}</span>
          </div>
          <IconCheck v-if="item.type === node.type" class="ml-4 size-3.5" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
