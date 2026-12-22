<script setup lang="ts" generic="K extends PropertyListKey">
import { computed, type VNode } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'
import {
  PropertyListRoot,
  useEditorPropertyList,
  useI18n,
  useSharedStyleBinding,
  type PropertyListActions,
  type PropertyListItemFor,
  type PropertyListKey
} from '@kalka/vue'

import AppliedStyle from '@/components/properties/styles/AppliedStyle.vue'
import StylePicker from '@/components/properties/styles/StylePicker.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import { LIST_KINDS } from './kinds'

/**
 * A section over one of the lists of the selected layers: its fills, strokes or effects. It holds
 * the buttons that add an item or apply a shared style; the owner draws the items.
 */
const { create, list } = defineProps<{
  list: K
  /** The item the add button puts on the layers. */
  create: () => PropertyListItemFor<K>
}>()
defineSlots<{
  default(props: {
    /** The items to draw: none while a shared style stands in for them, as in Figma. */
    rows: PropertyListItemFor<K>[]
    items: PropertyListItemFor<K>[]
    isMixed: boolean
    activeNode: SceneNode | null
    selectedNodeIds: string[]
    actions: PropertyListActions<K>
    /** Ends the undo step that edits in a row share. */
    flush: () => void
  }): VNode[]
}>()

const { panels } = useI18n()
const kind = LIST_KINDS[list]
const style = useSharedStyleBinding(kind.style)
const styled = computed(() => typeof style.styleId.value === 'string')
const { actions, active, activeNode, flush, isMixed, items, selectedNodeIds } =
  useEditorPropertyList(list)
const rows = computed(() => (styled.value ? [] : items.value))
</script>

<template>
  <PropertyListRoot
    v-if="active"
    v-slot="{ actions: edits }"
    :prop-key="list"
    :label="panels[kind.title]"
    :items="items"
    :mixed="isMixed"
    @add="actions.add"
    @remove="actions.remove"
    @update="actions.update"
    @patch="actions.patch"
    @toggle-visibility="actions.toggleVisibility"
    @reorder="actions.reorder"
  >
    <PanelSection :label="panels[kind.title]" :empty="!isMixed && items.length === 0">
      <template #actions>
        <StylePicker
          v-if="style.active.value && !styled"
          :kind="kind.style"
          :current-style-id="null"
          @apply="style.bind"
          @create="style.createStyle"
        />
        <IconButton :label="panels[kind.add]" @click="edits.add(create())">
          <icon-hugeicons-plus class="size-3.5" />
        </IconButton>
      </template>

      <AppliedStyle :binding="style" />
      <p v-if="isMixed && !styled" class="text-[11px] text-muted">{{ panels[kind.mixed] }}</p>

      <slot
        :rows="rows"
        :items="items"
        :is-mixed="isMixed"
        :active-node="activeNode"
        :selected-node-ids="selectedNodeIds"
        :actions="edits"
        :flush="flush"
      />
    </PanelSection>
  </PropertyListRoot>
</template>
