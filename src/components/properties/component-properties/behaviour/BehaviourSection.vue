<script setup lang="ts">
import { computed, ref } from 'vue'

import { useI18n, type BehaviourControl } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import SeverityIcon from '@/components/ui/feedback/SeverityIcon.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import AddBehaviourPicker from './AddBehaviourPicker.vue'
import BehaviourRow from './BehaviourRow.vue'
import BehaviourStates from './BehaviourStates.vue'
import { useBehaviourLabels } from './labels'
import { behaviourRows, type BehaviourEdits } from './rows'

/**
 * Makes a main component act as a control in preview. What the control needs, or already uses,
 * shows first and the rest folds away; anything missing can be created from its row.
 */
const { behaviour, edits } = defineProps<{
  behaviour: BehaviourControl | null
  edits: BehaviourEdits
}>()
const { locale, panels } = useI18n()
const labels = useBehaviourLabels()
/** Kept here so the rest stays unfolded from one component to the next. */
const unfolded = ref(false)

const rows = computed(() =>
  behaviour ? behaviourRows(behaviour, labels.value, edits) : { main: [], more: [] }
)

/** The states lead once they are drawn, or when nothing else has to be set up, as on a button. */
const statesLead = computed(() => {
  if (behaviour?.states.propertyId) return true
  return !rows.value.main.some((row) => row.kind === 'link' && row.required)
})

/** What the control still lacks, as a sentence such as "Still needed: Track and Thumb." */
const lacking = computed(() => {
  if (!behaviour || behaviour.missing.length === 0) return null
  const all = [...rows.value.main, ...rows.value.more]
  const names = behaviour.missing.map((id) => {
    if (id === 'states') return panels.value.behaviourStates
    return all.find((row) => row.id === id)?.label ?? labels.value.valueOf(behaviour.kind, id)
  })
  const list = new Intl.ListFormat(locale.value, { type: 'conjunction' })
  return panels.value.behaviourNextStep({ names: list.format(names) })
})
</script>

<template>
  <PanelSection :empty="!behaviour" :label="panels.behaviour">
    <template #actions>
      <IconButton v-if="behaviour" :label="panels.removeBehaviour" @click="edits.remove()">
        <icon-hugeicons-minus class="size-3.5" />
      </IconButton>
      <AddBehaviourPicker v-else @add="edits.add" />
    </template>

    <div v-if="behaviour" data-property="behaviour" class="flex flex-col gap-2">
      <div class="flex items-center gap-1.5 text-xs text-surface">
        <icon-hugeicons-mouse-pointer-click class="size-3.5 shrink-0 text-component" />
        <span class="min-w-0 flex-1 truncate font-medium">
          {{ labels.kind(behaviour.kind).label }}
        </span>
        <span
          v-if="!lacking"
          class="flex h-5 shrink-0 items-center gap-1 rounded bg-panel-field px-1.5 text-[10px] text-muted"
        >
          <icon-hugeicons-check class="size-3 text-success" />
          {{ panels.behaviourComplete }}
        </span>
      </div>
      <p
        v-if="lacking"
        data-property="behaviour-missing"
        role="status"
        class="flex items-start gap-1.5 rounded bg-issue-warning/10 px-1.5 py-1 text-[11px] leading-4 text-issue-warning"
      >
        <SeverityIcon class="mt-0.5 shrink-0" severity="warning" />
        {{ lacking }}
      </p>

      <BehaviourRow v-for="row in rows.main" :key="row.id" :row="row" />
      <BehaviourStates v-if="statesLead" :states="behaviour.states" :edits="edits" />

      <AppCollapsible
        v-if="rows.more.length > 0 || !statesLead"
        v-model:open="unfolded"
        data-property="behaviour-more"
        :label="panels.behaviourMoreOptions"
        :ui="{ icon: 'size-3', trigger: 'text-[11px] text-muted hover:text-surface' }"
      >
        <div class="flex flex-col gap-2 pt-2">
          <BehaviourRow v-for="row in rows.more" :key="row.id" :row="row" />
          <BehaviourStates v-if="!statesLead" :states="behaviour.states" :edits="edits" />
        </div>
      </AppCollapsible>
    </div>
  </PanelSection>
</template>
