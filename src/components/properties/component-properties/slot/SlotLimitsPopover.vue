<script setup lang="ts">
import { computed } from 'vue'

import { usePanelMessages, type SlotLimit } from '@kalka/vue'

import SettingsFlyout from '@/components/properties/panel/SettingsFlyout.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import SeverityIcon from '@/components/ui/feedback/SeverityIcon.vue'

/** Whether a slot's content keeps to its limits: a badge that opens the list of them. */
const { limits } = defineProps<{ limits: SlotLimit[] }>()
const emit = defineEmits<{ selectLayers: [] }>()
const panels = usePanelMessages()

const broken = computed(() => limits.reduce((count, limit) => count + (limit.met ? 0 : 1), 0))

const lines = computed(() =>
  limits.map((limit) => {
    const { kind, met } = limit
    if (kind !== 'preferred') {
      const say = panels.value[kind === 'minimum' ? 'slotMinimumLayers' : 'slotMaximumLayers']
      return { kind, met, text: say(limit.count) }
    }
    const detail = met ? undefined : panels.value.slotNonPreferredFound(limit.offending)
    return { kind, met, text: panels.value.slotPreferredOnly, detail }
  })
)
</script>

<template>
  <SettingsFlyout :heading="panels.slotLimits">
    <template #trigger>
      <button
        type="button"
        data-property="slot-limits"
        :data-issues="broken > 0 || undefined"
        class="flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded bg-panel-field px-1.5 text-[10px] text-muted outline-none hover:bg-hover hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus data-issues:bg-issue-warning/15 data-issues:text-issue-warning"
      >
        <icon-hugeicons-check v-if="broken === 0" class="size-3 text-success" />
        <SeverityIcon v-else severity="warning" />
        {{ panels.slotLimitCount(limits.length) }}
      </button>
    </template>
    <template v-if="broken > 0" #note>
      <span class="text-[11px] text-muted">{{ panels.slotLimitIssueCount(broken) }}</span>
    </template>
    <ul class="flex flex-col gap-2.5 p-3">
      <li v-for="line in lines" :key="line.kind" class="flex gap-2 text-xs text-surface">
        <icon-hugeicons-check v-if="line.met" class="mt-px size-3.5 shrink-0 text-success" />
        <SeverityIcon v-else class="mt-px size-3.5 shrink-0" severity="warning" />
        <div class="flex min-w-0 flex-1 flex-col items-start">
          <span>{{ line.text }}</span>
          <template v-if="line.detail">
            <span class="text-[11px] text-muted">{{ line.detail }}</span>
            <AppButton class="mt-1" variant="soft" @click="emit('selectLayers')">
              {{ panels.selectLayers }}
            </AppButton>
          </template>
        </div>
      </li>
    </ul>
  </SettingsFlyout>
</template>
