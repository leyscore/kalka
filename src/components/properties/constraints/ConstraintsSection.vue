<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { ConstraintType } from '@kalka/scene-graph'
import { ConstraintsControlRoot, MIXED, useI18n } from '@kalka/vue'
import type { ConstraintValue } from '@kalka/vue'

import ConstraintsPinControl from '@/components/properties/constraints/ConstraintsPinControl.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import constraintsTheme from '@/theme/constraints'

const { panels } = useI18n()
const classes = tv(constraintsTheme)()

/** An axis's constraints by name, and the row that stands for layers that differ. */
type Choice = ConstraintType | 'MIXED'
type Edges = 'start' | 'end' | 'both'

function choices(value: ConstraintValue, { both, end, start }: Record<Edges, string>) {
  const { constraintCenter, constraintScale, mixed } = panels.value
  const rows: { value: Choice; label: string }[] = [
    { value: 'MIN', label: start },
    { value: 'CENTER', label: constraintCenter },
    { value: 'MAX', label: end },
    { value: 'STRETCH', label: both },
    { value: 'SCALE', label: constraintScale }
  ]
  return value === MIXED ? [{ value: 'MIXED' as const, label: mixed }, ...rows] : rows
}

const axes = computed(() => {
  const p = panels.value
  return [
    {
      axis: 'horizontal' as const,
      label: p.horizontalConstraint,
      edges: { start: p.constraintLeft, end: p.constraintRight, both: p.constraintLeftAndRight }
    },
    {
      axis: 'vertical' as const,
      label: p.verticalConstraint,
      edges: { start: p.constraintTop, end: p.constraintBottom, both: p.constraintTopAndBottom }
    }
  ]
})
</script>

<template>
  <ConstraintsControlRoot v-slot="{ active, actions, ...shared }">
    <PanelSection v-if="active" :label="panels.constraints" data-property="constraints">
      <div :class="classes.root()">
        <ConstraintsPinControl
          :horizontal="shared.horizontal"
          :vertical="shared.vertical"
          :actions="actions"
        />
        <div :class="classes.selects()">
          <PanelFieldGroup v-for="{ axis, edges, label } in axes" :key="axis" :label="label">
            <AppSelect
              :label="label"
              :model-value="shared[axis] === MIXED ? 'MIXED' : shared[axis]"
              :options="choices(shared[axis], edges)"
              @update:model-value="
                (choice: Choice) => {
                  if (choice === 'MIXED') return
                  if (axis === 'horizontal') actions.setHorizontal(choice)
                  else actions.setVertical(choice)
                }
              "
            />
          </PanelFieldGroup>
        </div>
      </div>
    </PanelSection>
  </ConstraintsControlRoot>
</template>
