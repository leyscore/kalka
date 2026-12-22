<script setup lang="ts">
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'

import { usePanelMessages, type ComponentBinding, type ComponentBindingGroup } from '@kalka/vue'

import { sceneLayerIcon } from '@/app/editor/icons/layers'
import AppButton from '@/components/ui/button/AppButton.vue'
import { collapsibleContentMotion } from '@/theme/collapsible/collapsible'

import PropertyBindingRow from './PropertyBindingRow.vue'

/**
 * The layers a property drives. The same layer across several variants folds under one row that
 * says how many variants have it.
 */
const { disabled, groups, totalVariants } = defineProps<{
  /** Nothing can be unbound, as in a document open to view only. */
  disabled?: boolean
  totalVariants: number
  groups: ComponentBindingGroup[]
}>()
const emit = defineEmits<{ select: [id: string]; unbind: [binding: ComponentBinding] }>()

const panels = usePanelMessages()

/** Straight to the row's own events, however deep the row sits. */
const relay = {
  select: (id: string) => emit('select', id),
  unbind: (binding: ComponentBinding) => emit('unbind', binding)
}

function reach(count: number) {
  if (count === totalVariants) return panels.value.allVariants
  return panels.value.usedInVariants({ count, total: totalVariants })
}
</script>

<template>
  <template v-for="{ bindings, key, name, node } in groups" :key="key">
    <PropertyBindingRow
      v-if="bindings.length === 1"
      :binding="bindings[0]"
      :disabled="disabled"
      v-on="relay"
    />
    <CollapsibleRoot v-else v-slot="{ open }">
      <CollapsibleTrigger as-child>
        <AppButton variant="ghost" size="xs" class="w-full justify-start gap-1">
          <icon-hugeicons-chevron-right
            :data-open="open || undefined"
            class="size-3.5 shrink-0 transition-transform data-[open]:rotate-90 motion-reduce:transition-none"
          />
          <component :is="sceneLayerIcon(node)" aria-hidden="true" class="size-3.5 shrink-0" />
          <span class="min-w-0 truncate">{{ name }}</span>
          <span class="ml-auto text-3xs text-muted">{{ reach(bindings.length) }}</span>
        </AppButton>
      </CollapsibleTrigger>
      <CollapsibleContent :class="collapsibleContentMotion">
        <div class="flex flex-col gap-1 pl-3">
          <PropertyBindingRow
            v-for="binding in bindings"
            v-bind="{ binding, disabled }"
            :key="binding.nodeId"
            v-on="relay"
          />
        </div>
      </CollapsibleContent>
    </CollapsibleRoot>
  </template>
</template>
