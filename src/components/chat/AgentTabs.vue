<script setup lang="ts">
import {
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectItemText,
  SelectLabel,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectViewport
} from 'reka-ui'
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { MAX_AGENTS } from '@/app/ai/chat/team'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import { useSelectUI } from '@/components/ui/select/select'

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

/** The strip holds the main chat, the agents at work and the open one; the rest wait in a list. */
const STRIP = 3
const working = computed(() => tabs.filter((tab) => tab.working).length)
const shown = computed(() => {
  const [main, ...named] = tabs
  const picked = named
    .filter((tab) => tab.name === selected || tab.working)
    .sort((a, b) => Number(b.name === selected) - Number(a.name === selected))
    .slice(0, STRIP - 1)
  return main ? [main, ...picked] : picked
})
const rest = computed(() => tabs.filter((tab) => tab.name !== null && !shown.value.includes(tab)))
const restGroups = computed(() =>
  [
    { label: ai.value.agentsAtWork, tabs: rest.value.filter((tab) => tab.working) },
    { label: ai.value.agentsIdle, tabs: rest.value.filter((tab) => !tab.working) }
  ].filter((group) => group.tabs.length > 0)
)
const selectCls = useSelectUI({
  trigger:
    'h-6 w-auto shrink-0 gap-0.5 rounded-md border-0 bg-transparent px-1 text-xs text-muted shadow-none hover:bg-hover hover:text-surface',
  content: 'min-w-44',
  item: 'gap-2 pr-3 text-xs'
})
</script>

<template>
  <div class="flex items-center gap-1 px-3 pb-2" data-slot="agent-team">
    <div
      role="tablist"
      :aria-label="ai.agentTabs"
      class="flex min-w-0 gap-0.5 overflow-hidden"
      data-slot="agent-tabs"
    >
      <div
        v-for="tab in shown"
        :key="tab.name ?? ''"
        class="group flex h-6 max-w-28 min-w-0 shrink-0 items-center rounded-md text-xs transition-colors hover:bg-hover data-[active]:bg-surface/10 data-[active]:text-surface data-[active]:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-surface)_8%,transparent)]"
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
          <span class="truncate">{{ tab.label }}</span>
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
    <!-- Agents that finished stay listed, quiet, so the person can open them or call them by name. -->
    <SelectRoot
      v-if="rest.length > 0"
      :model-value="''"
      @update:model-value="(name) => typeof name === 'string' && name && emit('select', name)"
    >
      <SelectTrigger
        :aria-label="ai.moreAgents({ count: rest.length })"
        :class="selectCls.trigger"
        data-slot="more-agents"
      >
        +{{ rest.length }}
        <icon-hugeicons-chevron-down class="size-3" />
      </SelectTrigger>
      <SelectPortal>
        <SelectContent
          position="popper"
          align="end"
          :side-offset="4"
          :collision-padding="8"
          :class="selectCls.content"
        >
          <SelectViewport :class="selectCls.viewport">
            <SelectGroup v-for="group in restGroups" :key="group.label">
              <SelectLabel class="px-2 pt-1.5 pb-1 text-[11px] text-muted">{{
                group.label
              }}</SelectLabel>
              <SelectItem
                v-for="tab in group.tabs"
                :key="tab.name ?? ''"
                :value="tab.name ?? ''"
                :text-value="tab.label"
                :class="selectCls.item"
              >
                <AgentCreature
                  :seed="tab.label"
                  class="size-4 shrink-0"
                  :class="tab.working ? 'text-accent' : 'text-muted opacity-60'"
                />
                <SelectItemText>{{ tab.label }}</SelectItemText>
                <span class="ml-auto pl-3 font-mono text-[10px] text-muted">@{{ tab.label }}</span>
              </SelectItem>
            </SelectGroup>
          </SelectViewport>
        </SelectContent>
      </SelectPortal>
    </SelectRoot>
    <span
      class="ml-auto flex shrink-0 items-center gap-1 pl-1 font-mono text-[10px] text-muted tabular-nums"
      data-slot="agents-working"
      :aria-label="ai.agentsWorkingOf({ count: working, max: MAX_AGENTS })"
      role="status"
      >{{ working }}/{{ MAX_AGENTS }}</span
    >
  </div>
</template>
