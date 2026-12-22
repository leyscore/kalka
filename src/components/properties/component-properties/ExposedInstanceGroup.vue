<script setup lang="ts">
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'

import { useComponentProperties, useEditor, useSceneComputed } from '@kalka/vue'

import { collapsibleContentMotion } from '@/theme/collapsible/collapsible'

import InstancePropertyList from './InstancePropertyList.vue'

/** The properties of a nested instance its component exposes, folding under its name. */
const { instanceId, name } = defineProps<{ instanceId: string; name: string }>()

const { graph } = useEditor()
const target = useSceneComputed(() => graph.getNode(instanceId))
const edits = useComponentProperties(() => (target.value ? [target.value] : []))
</script>

<template>
  <CollapsibleRoot v-if="edits.controls.value.length > 0" v-slot="{ open }" default-open>
    <CollapsibleTrigger
      :data-exposed-instance="name"
      class="flex h-7 w-full items-center gap-1 text-left text-xs text-surface"
    >
      <icon-hugeicons-chevron-right
        aria-hidden="true"
        :data-open="open || undefined"
        class="size-3 shrink-0 text-muted transition-transform data-[open]:rotate-90 motion-reduce:transition-none"
      />
      <icon-hugeicons-component aria-hidden="true" class="size-3.5 shrink-0 text-component" />
      <span class="truncate">{{ name }}</span>
    </CollapsibleTrigger>
    <CollapsibleContent :class="collapsibleContentMotion">
      <div class="flex flex-col gap-1 pl-4"><InstancePropertyList :edits="edits" /></div>
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
