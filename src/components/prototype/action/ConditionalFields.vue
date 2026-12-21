<script setup lang="ts">
import type { VNode } from 'vue'

import {
  createNodeAction,
  type PrototypeAction,
  type PrototypeConditionalAction
} from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import {
  addElse,
  addElseIf,
  isElseBlock,
  startingCondition,
  type ConditionBlock
} from '@/app/prototype/edit'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import { prototypePanel } from '@/theme/prototype/panel'

import ExpressionField from './ExpressionField.vue'
import { useActionTargets } from './targets'

/**
 * Conditional: an If, any number of Else ifs and an Else, each with its condition and the
 * actions it runs. The `action` slot draws the editor of one of those actions.
 */
const { action } = defineProps<{ action: PrototypeConditionalAction }>()
const emit = defineEmits<{ update: [action: PrototypeConditionalAction] }>()
defineSlots<{
  action(props: {
    action: PrototypeAction
    update: (next: PrototypeAction) => void
    remove: () => void
  }): VNode[]
}>()
const m = usePrototypeMessages()
const theme = prototypePanel()
const { variables } = useActionTargets()

function setBlocks(blocks: ConditionBlock[]) {
  emit('update', { ...action, blocks })
}

function setBlock(index: number, changes: Partial<ConditionBlock>) {
  setBlocks(action.blocks.with(index, { ...action.blocks[index], ...changes }))
}

function labelOf(block: ConditionBlock, index: number): string {
  if (index === 0) return m.value.ifLabel
  return isElseBlock(block, index) ? m.value.elseLabel : m.value.elseIf
}
</script>

<template>
  <div
    v-for="(block, index) in action.blocks"
    :key="index"
    data-test-id="prototype-condition-block"
    :class="theme.branch()"
  >
    <PanelItemRow>
      <span :class="theme.branchLabel()">{{ labelOf(block, index) }}</span>
      <template v-if="index > 0" #rail="{ removeClass }">
        <IconButton
          :label="m.removeBlock"
          :class="[removeClass, 'shrink-0']"
          @click="setBlocks(action.blocks.toSpliced(index, 1))"
        >
          <icon-hugeicons-minus class="size-3.5" />
        </IconButton>
      </template>
    </PanelItemRow>
    <ExpressionField
      v-if="!isElseBlock(block, index)"
      :label="m.conditional"
      :placeholder="m.conditionPlaceholder"
      :expression="block.condition"
      @update="setBlock(index, { condition: $event })"
    />
    <template v-for="(nested, at) in block.actions" :key="at">
      <slot
        name="action"
        :action="nested"
        :update="(next) => setBlock(index, { actions: block.actions.with(at, next) })"
        :remove="() => setBlock(index, { actions: block.actions.toSpliced(at, 1) })"
      />
    </template>
    <AppButton
      size="xs"
      :class="theme.add()"
      data-test-id="prototype-add-action"
      @click="setBlock(index, { actions: [...block.actions, createNodeAction(null)] })"
    >
      <icon-hugeicons-plus-sign class="size-3" />
      {{ m.addAction }}
    </AppButton>
  </div>
  <div :class="theme.branchButtons()">
    <AppButton
      size="xs"
      data-test-id="prototype-add-else-if"
      @click="setBlocks(addElseIf(action.blocks, startingCondition(variables)))"
    >
      {{ m.addElseIf }}
    </AppButton>
    <AppButton
      v-if="!action.blocks.some(isElseBlock)"
      size="xs"
      data-test-id="prototype-add-else"
      @click="setBlocks(addElse(action.blocks))"
    >
      {{ m.addElse }}
    </AppButton>
  </div>
</template>
