<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed, ref, type Component } from 'vue'

import { layerTypeOptions } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { IconFrame, IconGroup, IconSection } from '@/app/editor/icons/layers'
import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import type { MenuAction } from '@/components/properties/panel/actions'
import Tip from '@/components/ui/overlay/Tip.vue'

/** As in Figma, a frame, a group and a section turn into one another in place. */
const { node } = defineProps<{ node: SceneNode; icon: Component | undefined }>()
const store = useEditorStore()
const { panels, tools } = useI18n()

const open = ref(false)
const kinds = computed(() => [
  { type: 'SECTION' as const, icon: IconSection, label: tools.value.section },
  { type: 'FRAME' as const, icon: IconFrame, label: panels.value.frame },
  { type: 'GROUP' as const, icon: IconGroup, label: panels.value.group }
])
/** Read again at each opening: what a layer may become depends on where it sits now. */
const actions = computed(() => {
  const allowed = open.value ? layerTypeOptions(store.graph, node) : undefined
  return kinds.value.map(({ icon, label, type }): MenuAction => {
    const checked = type === node.type
    return {
      id: `layer-type-${type}`,
      label,
      icon,
      checked,
      disabled: !allowed?.[type],
      run: () => {
        if (!checked) store.convertLayerType(node.id, type)
      }
    }
  })
})
</script>

<template>
  <ActionMenu v-model:open="open" align="start" width="min-w-36" :groups="[{ actions }]">
    <Tip :label="panels.layerType">
      <DropdownMenuTrigger
        :aria-label="panels.layerType"
        class="-mx-1 -my-1.5 flex h-6 items-center gap-0.5 rounded-md px-1 text-muted hover:bg-hover hover:text-surface data-[state=open]:bg-active data-[state=open]:text-surface"
      >
        <component :is="icon" class="size-3.5" />
        <icon-hugeicons-chevron-down class="size-3" />
      </DropdownMenuTrigger>
    </Tip>
    <template #icon="{ action }">
      <component :is="action.icon" class="size-3.5 shrink-0 text-muted" />
    </template>
  </ActionMenu>
</template>
