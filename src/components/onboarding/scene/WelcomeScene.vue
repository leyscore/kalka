<script setup lang="ts">
import { computed, type Component } from 'vue'

import { useI18n } from '@kalka/vue'

import type { WelcomeStep } from '@/app/onboarding/welcome'
import BrandMark from '@/components/brand/BrandMark.vue'
import PixelSky from '@/components/brand/PixelSky.vue'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import ChatAgentBanner from '@/components/chat/ChatAgentBanner.vue'
import ChatComposer from '@/components/chat/ChatComposer.vue'
import { welcomeScene } from '@/theme/onboarding'

import WelcomeCursor from './WelcomeCursor.vue'

/**
 * The welcome's illustration: the kalka.design sky with pieces of Kalka on it, the ones each step
 * talks about. A page being drawn, the cursors of the person and of Kalka's agent, the agent's
 * chat and, from the voice step on, the chat's real field, where holding Space dictates.
 */
const {
  step,
  name,
  color,
  agent,
  job = null
} = defineProps<{
  step: WelcomeStep
  /** The person's name as typed so far, or their placeholder name. */
  name: string
  /** The person's color, as a CSS color. */
  color: string
  /** The agent the person will design with, its logo, or Kalka's own. */
  agent: { name: string; logo: Component | null }
  job?: string | null
}>()

const { welcome } = useI18n()
const ui = welcomeScene()
/** Kalka's own agent shows in the first color agents take after the person's. */
const AGENT_COLOR = '#e68c00'

const view = computed(() => {
  if (step === 'start' || step === 'claude') return 'draw'
  if (step === 'about') return 'comment'
  if (step === 'ai') return 'chat'
  return 'voice'
})
</script>

<template>
  <div :class="ui.root()" :data-view="view" :aria-hidden="step !== 'voice'">
    <PixelSky place="band" />
    <span :class="ui.brand()" aria-hidden="true">
      <BrandMark variant="micro" appearance="dark" decorative :class="ui.brandMark()" />
      Kalka
    </span>

    <div :class="ui.stage()">
      <div :class="ui.board()" aria-hidden="true">
        <span :class="ui.boardName()">{{ welcome.sceneHome }}</span>
        <div :class="ui.page()">
          <div :class="ui.pageNav()">
            <span :class="ui.pageLogo()" />
            <span :class="ui.pageLinks()"><i /><i /><i /></span>
          </div>
          <span :class="ui.pageTitle()" data-line="1" />
          <span :class="ui.pageTitle()" data-line="2" />
          <span :class="ui.pageText()" />
          <span :class="ui.pageButtons()"><i /><i /></span>
          <span :class="ui.pageHero()" />
        </div>
      </div>

      <template v-if="view === 'draw'">
        <WelcomeCursor name="Kalka" :color="AGENT_COLOR" agent :class="ui.agentCursor()" />
        <WelcomeCursor :name="name" :color="color" :class="ui.personCursor()" />
        <code :class="ui.code()"
          ><span :class="ui.codeTag()">&lt;section</span>{{ ' '
          }}<span :class="ui.codeAttr()">class</span>=<span :class="ui.codeValue()">"hero"</span
          ><span :class="ui.codeTag()">&gt;</span></code
        >
      </template>

      <template v-else-if="view === 'comment'">
        <WelcomeCursor :name="name" :color="color" :class="ui.personCursor()" />
        <div :class="ui.comment()">
          <div :class="ui.commentHead()">
            <span :class="ui.commentAvatar()" :style="{ color: AGENT_COLOR }">
              <AgentCreature seed="Kalka" class="size-3.5" />
            </span>
            <span :class="ui.commentName()">Kalka</span>
            <span :class="ui.commentTime()">{{ welcome.sceneNow }}</span>
          </div>
          <p :class="ui.commentText()">{{ welcome.sceneComment({ name }) }}</p>
          <span v-if="job" :class="ui.commentJob()">{{ job }}</span>
        </div>
      </template>

      <template v-else-if="view === 'chat'">
        <WelcomeCursor :name="agent.name" :color="AGENT_COLOR" agent :class="ui.agentCursor()" />
        <div :class="ui.chat()">
          <div class="chat-sky">
            <ChatAgentBanner
              :name="agent.name"
              :color="AGENT_COLOR"
              state="working"
              :status="welcome.sceneDrawing"
            />
          </div>
          <div :class="ui.messages()">
            <p :class="ui.userMessage()">{{ welcome.scenePrompt }}</p>
            <p :class="ui.agentMessage()">
              <component :is="agent.logo" v-if="agent.logo" class="size-4 shrink-0" />
              {{ welcome.sceneReply }}
            </p>
            <span :class="ui.run()"><span :class="ui.runBar()" /></span>
          </div>
        </div>
      </template>

      <!-- The chat as it is, its field included: holding Space in it dictates. -->
      <div v-else :class="ui.chat()" :inert="step !== 'voice'">
        <div class="chat-sky">
          <ChatAgentBanner
            :name="agent.name"
            :color="AGENT_COLOR"
            state="ready"
            :status="welcome.sceneReadyStatus"
          />
        </div>
        <div :class="ui.messages()">
          <p :class="ui.userMessage()">{{ welcome.scenePrompt }}</p>
          <p :class="ui.agentMessage()">{{ welcome.sceneDone }}</p>
        </div>
        <ChatComposer status="ready" />
      </div>
    </div>
  </div>
</template>
