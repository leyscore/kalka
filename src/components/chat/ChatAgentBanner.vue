<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { ref } from 'vue'

import { useI18n } from '@kalka/vue'

import AgentCreature from '@/components/chat/AgentCreature.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { chatSkyTheme, type AgentBannerState } from '@/theme/chat/sky'

/** Another agent at work in the document, as the banner lists it. */
interface BannerAgent {
  id: string
  name: string
  /** What it says it is doing, from `set_status`; empty while it has not said. */
  note: string
  /** Its color, as a CSS color. */
  color: string
}

/**
 * The agent in the chat's sky: its creature in a glass tile, its name, and what it is doing.
 * Other agents at work fold into one chip, whose list names each and goes to it.
 */
const {
  name,
  color,
  state,
  status,
  others = []
} = defineProps<{
  name: string
  /** The agent's color, as a CSS color. */
  color: string
  state: AgentBannerState
  /** One short line, such as "Composing the hero" or "Waiting for you". */
  status: string
  /** Other agents at work in the document. */
  others?: BannerAgent[]
}>()

const emit = defineEmits<{ show: [agentId: string] }>()

/** Dots the chip shows; the count says how many there are in all. */
const MAX_DOTS = 3

const { ai, collaboration } = useI18n()
const ui = chatSkyTheme()
const popover = usePopoverUI({ content: 'z-50 flex w-72 flex-col gap-0.5 p-1' })
const open = ref(false)

function show(agentId: string) {
  open.value = false
  emit('show', agentId)
}
</script>

<template>
  <div :class="ui.agent()" data-slot="chat-agent-banner" :data-state="state">
    <span :class="ui.tile()">
      <AgentCreature :seed="name" :class="ui.creature()" :data-state="state" :style="{ color }" />
    </span>
    <div :class="ui.text()">
      <span :class="ui.name()">{{ name }}</span>
      <span :class="ui.status()" role="status">
        <span aria-hidden="true" :class="ui.dot()" :data-state="state" />
        <span :class="ui.statusText()">{{ status }}</span>
      </span>
    </div>
    <PopoverRoot v-if="others.length > 0" v-model:open="open">
      <PopoverTrigger
        :class="ui.others()"
        :aria-label="ai.otherAgentsWorking({ count: others.length })"
        data-test-id="chat-other-agents"
      >
        <span aria-hidden="true" :class="ui.othersDots()">
          <span
            v-for="other in others.slice(0, MAX_DOTS)"
            :key="other.id"
            :class="ui.othersDot()"
            :style="{ background: other.color }"
          />
        </span>
        +{{ others.length }}
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          :class="popover.content"
          :side-offset="6"
          align="end"
          data-test-id="chat-other-agents-list"
        >
          <button
            v-for="other in others"
            :key="other.id"
            type="button"
            :class="ui.otherRow()"
            :aria-label="collaboration.follow({ name: other.name })"
            @click="show(other.id)"
          >
            <span :class="ui.otherTile()" :style="{ background: other.color }">
              <AgentCreature :seed="other.name" :class="ui.otherCreature()" />
            </span>
            <span :class="ui.otherName()">{{ other.name }}</span>
            <span :class="ui.otherNote()">{{ other.note || ai.agentWorking }}</span>
            <icon-hugeicons-view aria-hidden="true" :class="ui.otherShow()" />
          </button>
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>
    <span v-if="state === 'working'" aria-hidden="true" :class="ui.progress()">
      <span :class="ui.liquid()" />
    </span>
  </div>
</template>
