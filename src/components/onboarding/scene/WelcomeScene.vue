<script setup lang="ts">
import type { UIMessage } from 'ai'
import { computed, type Component } from 'vue'

import { useI18n } from '@kalka/vue'

import type { RunProgress } from '@/app/ai/chat/progress/live'
import type { WelcomeStep } from '@/app/onboarding/welcome'
import BrandMark from '@/components/brand/BrandMark.vue'
import ChatAgentBanner from '@/components/chat/ChatAgentBanner.vue'
import ChatComposer from '@/components/chat/ChatComposer.vue'
import ChatMessage from '@/components/chat/ChatMessage.vue'
import ChatRunProgress from '@/components/chat/ChatRunProgress.vue'
import { welcomeScene } from '@/theme/onboarding'

/**
 * The welcome's illustration: Kalka's own agent panel, as the chat draws it, on the kalka.design
 * sky. Its banner, messages, tool calls, progress and field are the chat's components, given a
 * conversation that follows the person's answers; on the voice step its field is the real one,
 * where holding Space dictates.
 */
const {
  step,
  name,
  agent,
  job = null
} = defineProps<{
  step: WelcomeStep
  /** The person's name as typed so far, or their placeholder name. */
  name: string
  /** The agent the person will design with: Kalka's own until one is connected. */
  agent: { name: string; logo: Component | null }
  job?: string | null
}>()

const { welcome } = useI18n()
const ui = welcomeScene()
/** Kalka's own agent shows in the first color agents take after the person's. */
const AGENT_COLOR = '#e68c00'
const SECTIONS = ['Hero', 'Menu', 'Subscription', 'Visit us', 'Footer']

const view = computed(() => {
  if (step === 'about') return 'about'
  if (step === 'ai') return 'agent'
  if (step === 'voice' || step === 'ready') return 'done'
  return 'drawing'
})

const shownAgent = computed(() => (view.value === 'agent' ? agent : { name: 'Kalka', logo: null }))

function text(id: string, role: UIMessage['role'], value: string): UIMessage {
  return { id, role, parts: [{ type: 'text', text: value }] }
}

/** Sections written so far, then the one being written. */
function writing(done: number): UIMessage['parts'] {
  return SECTIONS.slice(0, done + 1).map((section, index) => ({
    type: 'tool-write_html',
    toolCallId: `section-${index}`,
    state: index < done ? 'output-available' : 'input-available',
    input: { name: section },
    ...(index < done ? { output: { ok: true } } : {})
  })) as UIMessage['parts']
}

const messages = computed<UIMessage[]>(() => {
  const prompt = text('prompt', 'user', welcome.value.scenePrompt)
  if (view.value === 'about') {
    const asked = text('ask', 'assistant', welcome.value.sceneAsk({ name }))
    return job ? [asked, text('job', 'user', job)] : [asked]
  }
  if (view.value === 'done') {
    const reply: UIMessage = {
      ...text('reply', 'assistant', welcome.value.sceneDone),
      metadata: { run: { startedAt: 0, finishedAt: 154_000, tokens: 21_800 } }
    }
    return [prompt, reply]
  }
  const done = view.value === 'agent' ? 3 : 1
  return [
    prompt,
    {
      id: 'reply',
      role: 'assistant',
      parts: [{ type: 'text', text: welcome.value.sceneReply }, ...writing(done)]
    }
  ]
})

const progress = computed<RunProgress | null>(() => {
  if (view.value !== 'drawing' && view.value !== 'agent') return null
  const done = view.value === 'agent' ? 3 : 1
  return {
    running: true,
    elapsed: done * 31_000,
    tokens: done * 4_200,
    sections: SECTIONS.map((section, index) => ({
      name: section,
      height: 480,
      done: index < done
    })),
    currentSection: SECTIONS[done] ?? null,
    phase: 'build',
    remaining: (SECTIONS.length - done) * 30_000,
    limitLeft: null
  }
})

const working = computed(() => progress.value !== null)
</script>

<template>
  <div :class="ui.root()" :aria-hidden="step !== 'voice'">
    <span :class="ui.brand()" aria-hidden="true">
      <BrandMark variant="micro" appearance="dark" decorative :class="ui.brandMark()" />
      Kalka
    </span>

    <!-- The chat as it is: the voice step's field is the real one, where holding Space dictates. -->
    <div :class="ui.panel()" :inert="step !== 'voice'">
      <div class="chat-sky">
        <ChatAgentBanner
          :name="shownAgent.name"
          :color="AGENT_COLOR"
          :state="working ? 'working' : 'ready'"
          :status="working ? welcome.sceneDrawing : welcome.sceneReadyStatus"
        />
      </div>
      <div :class="ui.messages()">
        <ChatMessage
          v-for="(message, index) in messages"
          :key="message.id"
          :message="message"
          :streaming="working && index === messages.length - 1"
        />
      </div>
      <ChatRunProgress v-if="progress" :progress="progress" />
      <ChatComposer :status="working ? 'streaming' : 'ready'" />
    </div>
  </div>
</template>
