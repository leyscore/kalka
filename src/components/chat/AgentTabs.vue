<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { MAX_AGENTS } from '@/app/ai/chat/team'

/** One agent in the chat's tab strip: the main chat, or one the person named with @Name. */
export interface AgentTab {
  /** Null for the main chat. */
  name: string | null
  label: string
  working: boolean
}

const { tabs, selected } = defineProps<{ tabs: readonly AgentTab[]; selected: string | null }>()
const emit = defineEmits<{ select: [name: string | null]; close: [name: string] }>()
const ai = useAIMessages()
const working = computed(() => tabs.filter((tab) => tab.working).length)
</script>

<template>
  <div class="flex items-center gap-1 px-3 pt-2.5 pb-2" data-slot="agent-team">
    <div
      role="tablist"
      :aria-label="ai.agentTabs"
      class="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]"
      data-slot="agent-tabs"
    >
      <div
        v-for="tab in tabs"
        :key="tab.name ?? ''"
        class="group flex h-6 shrink-0 items-center rounded-md text-xs transition-colors hover:bg-hover data-[active]:bg-surface/10 data-[active]:text-surface data-[active]:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-surface)_8%,transparent)]"
        :class="tab.working ? 'text-surface' : 'text-muted'"
        :data-active="selected === tab.name || undefined"
        :data-working="tab.working || undefined"
      >
        <button
          type="button"
          role="tab"
          class="flex h-full min-w-0 cursor-pointer items-center gap-1.5 pl-2"
          :class="tab.name ? 'pr-1' : 'pr-2'"
          :aria-selected="selected === tab.name"
          :data-agent="tab.name ?? 'main'"
          @click="emit('select', tab.name)"
        >
          <span
            v-if="tab.working"
            aria-hidden="true"
            class="size-1.5 shrink-0 animate-pulse rounded-full bg-accent"
          />
          <span class="max-w-32 truncate whitespace-nowrap">{{ tab.label }}</span>
        </button>
        <button
          v-if="tab.name"
          type="button"
          class="mr-1 flex size-4 shrink-0 cursor-pointer items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-100 group-data-[active]:opacity-100 hover:bg-hover focus-visible:opacity-100"
          :aria-label="ai.closeAgent({ name: tab.name })"
          @click="emit('close', tab.name)"
        >
          <icon-hugeicons-cancel-01 class="size-3" />
        </button>
      </div>
    </div>
    <span
      class="ml-auto flex shrink-0 items-center gap-1 pl-1 font-mono text-[10px] text-muted tabular-nums"
      data-slot="agents-working"
      :aria-label="ai.agentsWorkingOf({ count: working, max: MAX_AGENTS })"
      role="status"
      >{{ working }}/{{ MAX_AGENTS }}</span
    >
  </div>
</template>
