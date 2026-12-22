<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import IconUnion from '~icons/hugeicons/combine'
import IconSubtract from '~icons/hugeicons/copy-minus'
import IconExclude from '~icons/hugeicons/copy-x'
import IconFlatten from '~icons/hugeicons/list-collapse'
import IconIntersect from '~icons/hugeicons/squares-intersect'

import { useI18n } from '@kalka/vue'

import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import { useCommandActions } from '@/components/properties/panel/actions'
import Tip from '@/components/ui/overlay/Tip.vue'

/** The ways to make one shape of several. */
const { commands } = useI18n()
const actions = useCommandActions(
  {
    'boolean-operation-booleanUnion': 'selection.booleanUnion',
    'boolean-operation-booleanSubtract': 'selection.booleanSubtract',
    'boolean-operation-booleanIntersect': 'selection.booleanIntersect',
    'boolean-operation-booleanExclude': 'selection.booleanExclude',
    'boolean-operation-flatten': 'selection.flatten'
  },
  {
    'boolean-operation-booleanUnion': IconUnion,
    'boolean-operation-booleanSubtract': IconSubtract,
    'boolean-operation-booleanIntersect': IconIntersect,
    'boolean-operation-booleanExclude': IconExclude,
    'boolean-operation-flatten': IconFlatten
  }
)
</script>

<template>
  <ActionMenu :groups="[{ actions }]" width="min-w-44">
    <Tip :label="commands.booleanOperations">
      <DropdownMenuTrigger
        data-test-id="boolean-operations-trigger"
        class="flex h-7 items-center gap-1 rounded-md px-1.5 text-muted hover:bg-hover hover:text-surface data-[state=open]:bg-active data-[state=open]:text-surface"
      >
        <IconUnion class="size-4" />
        <icon-hugeicons-chevron-down class="size-3" />
      </DropdownMenuTrigger>
    </Tip>
    <template #icon="{ action }">
      <component :is="action.icon" class="size-3.5 shrink-0 text-muted" />
    </template>
  </ActionMenu>
</template>
