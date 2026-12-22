<script setup lang="ts">
import { DialogContent, DialogRoot } from 'reka-ui'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { agentDiscovery } from '@/app/ai/agents/discovery'
import { useCollabIdentity } from '@/app/collab/identity'
import { useWelcomeIdeas } from '@/app/onboarding/ideas'
import { useWelcomeVoice } from '@/app/onboarding/voice'
import {
  chooseVoiceFromWelcome,
  closeWelcome,
  connectAgentFromWelcome,
  nextWelcomeStep,
  previousWelcomeStep,
  WELCOME_STEPS,
  welcomeMounted,
  welcomeOpen,
  welcomeStep,
  welcomeStepIndex,
  type WelcomeStep
} from '@/app/onboarding/welcome'
import { animationsEnabled } from '@/app/shell/motion'
import ChatComposer from '@/components/chat/ChatComposer.vue'
import { SPEECH_MODEL_NAMES, useSpeechModelWords } from '@/components/dictation/models'
import LibraryList from '@/components/references/LibraryList.vue'
import { welcomeScreen } from '@/theme/onboarding'

import { loopTab } from './focus-loop'
import WelcomeScene from './scene/WelcomeScene.vue'
import { useWelcomeAgents } from './useWelcomeAgents'
import { useWelcomeAnswers } from './useWelcomeAnswers'
import WelcomeFirstDesign from './WelcomeFirstDesign.vue'
import WelcomeIntro from './WelcomeIntro.vue'
import WelcomeQuestion from './WelcomeQuestion.vue'
import WelcomeStepClaude from './WelcomeStepClaude.vue'

/**
 * The welcome is a conversation with Pebble: one question at a time, the last answer above it,
 * and beside them the page Pebble is drawing. Picking an answer goes on by itself.
 */
const { welcome, locale } = useI18n()
const identity = useCollabIdentity()
const ui = welcomeScreen()
const nameInput = useTemplateRef<HTMLInputElement>('nameInput')
const name = ref(identity.hasChosenName.value ? identity.name.value : '')
const shownName = computed(() => name.value.trim() || identity.guestName)

const { profile, questions, answer } = useWelcomeAnswers()
const { agents, connected, found } = useWelcomeAgents()

/** Where the conversation stands; the MCP screen belongs to the AI question. */
const position = computed(() =>
  welcomeStepIndex(welcomeStep.value === 'claude' ? 'ai' : welcomeStep.value)
)
const progress = computed(() =>
  welcome.value.stepOf({ current: position.value + 1, total: WELCOME_STEPS.length })
)
const filled = computed(
  () => `${Math.max(8, (position.value / (WELCOME_STEPS.length - 1)) * 100)}%`
)

const ideas = useWelcomeIdeas()

const language = computed(() => locale.value)
const voiceStep = useWelcomeVoice(language)
const { voice, chosen } = voiceStep
const download = voiceStep.progress

const modelWords = useSpeechModelWords()
const models = computed(() => {
  const current = voice.value
  if (current.kind !== 'choose') return []
  return current.models.map((id, index) => ({
    id,
    ...modelWords.value(id),
    recommended: index === 0
  }))
})
const voiceIntro = computed(() => {
  const w = welcome.value
  return {
    looking: w.voiceWebIntro,
    system: w.voiceSystemIntro,
    installed: w.voiceInstalledIntro,
    choose: w.voiceChooseIntro,
    web: w.voiceWebIntro
  }[voice.value.kind]
})
const downloading = computed(() => download.value?.status === 'downloading')

/** Arrow keys move the choice among the models, as in any radio group. */
function moveChoice(offset: number): void {
  const list = models.value
  const index = list.findIndex((model) => model.id === chosen.value)
  const next = list[(index + offset + list.length) % list.length]
  if (next) chosen.value = next.id
}

// ---- The conversation

/** The question about the person this step asks, if it is one of those. */
const choice = computed(() => {
  const step = welcomeStep.value
  return step === 'about' || step === 'team' || step === 'source' ? step : null
})

/** What Pebble asks at each step, and the sentence under it. */
const asked = computed<{ ask: string; more: string | null }>(() => {
  const w = welcome.value
  const known = name.value.trim()
  const says: Record<WelcomeStep, [ask: string, more: string | null]> = {
    start: [w.helloTitle, w.helloIntro],
    about: [known ? w.jobAskNamed({ name: known }) : w.jobLabel, w.answersStay],
    team: [w.teamAsk, null],
    source: [w.sourceLabel, w.sourceIntro],
    ai: [w.aiAsk, found.value ? w.aiFound : w.aiNone],
    claude: [w.claudeTitle, w.claudeIntro],
    ideas: [w.ideasAsk, w.ideasMore],
    voice: [w.voiceTitle, voiceIntro.value],
    ready: [w.readyAsk, downloading.value ? w.readyDownloading : w.readyMore]
  }
  const [ask, more] = says[welcomeStep.value]
  return { ask, more }
})

/** What the person answered at each step; null when they said nothing. */
function answered(step: WelcomeStep | null): string | null {
  switch (step) {
    case 'start':
      return name.value.trim() || null
    case 'about':
    case 'team':
    case 'source':
      return answer(step)
    case 'ai':
      return connected.value.map(({ label }) => label).join(', ') || null
    case 'ideas':
      return ideas.names.value.join(', ') || null
    default:
      return null
  }
}
const said = computed(() =>
  welcomeStep.value === 'claude' ? null : answered(previousWelcomeStep(welcomeStep.value))
)

// ---- Steps

/** The name is the one collaborators see, kept on this computer like the rest. */
function keepAnswers(): void {
  if (name.value.trim()) identity.setName(name.value)
}

function next(): void {
  keepAnswers()
  const step = nextWelcomeStep(welcomeStep.value)
  if (step) welcomeStep.value = step
  else finish()
}

/** Goes on with the libraries that stand switched on; signing in or a failure never holds it. */
function keepIdeasAndNext(): void {
  void ideas.keep()
  next()
}

async function downloadAndNext(): Promise<void> {
  await voiceStep.download()
  next()
}

function back(): void {
  keepAnswers()
  const step = previousWelcomeStep(welcomeStep.value)
  if (step) welcomeStep.value = step
}

/** Continue, which keeps what the step shows; the MCP screen returns to the AI step's order. */
function proceed(): void {
  if (welcomeStep.value === 'claude') welcomeStep.value = nextWelcomeStep('ai') ?? 'ready'
  else if (welcomeStep.value === 'ideas') keepIdeasAndNext()
  else next()
}
/** What can wait: connecting something, and a question left without an answer. */
const canWait = computed(() =>
  choice.value ? !answer(choice.value) : ['ai', 'ideas', 'voice'].includes(welcomeStep.value)
)

function finish(): void {
  keepAnswers()
  closeWelcome()
}

/** Dictation's own settings, over the welcome, which waits on this step until they close. */
function chooseVoice(): void {
  keepAnswers()
  chooseVoiceFromWelcome()
}

function showMCP(): void {
  keepAnswers()
  welcomeStep.value = 'claude'
}

/** An answer picked goes on to the next question, as in any conversation. */
function pick(choose: () => void): void {
  choose()
  next()
}

/** The name is the first thing to fill in, not the skip link that comes first in the page. */
function focusName(event: Event): void {
  if (!nameInput.value) return
  event.preventDefault()
  nameInput.value.focus()
}

// Leaving by Back or a link keeps what was typed, as Skip setup does.
watch(welcomeOpen, (open) => {
  if (!open) keepAnswers()
})

// Each new step starts at its title, for keyboards and screen readers alike.
const column = useTemplateRef<HTMLElement>('column')
watch(welcomeStep, async (step) => {
  if (step === 'voice') void voiceStep.look()
  if (step === 'start') return
  await nextTick()
  column.value?.querySelector<HTMLElement>('h2')?.focus()
})

function onOpenChange(open: boolean): void {
  if (!open) finish()
}

onMounted(() => {
  welcomeMounted.value = true
})

/** The opening plays as the welcome starts, unless motion is reduced; not on coming back to a step. */
const intro = ref(false)
watch(
  welcomeOpen,
  (open) => {
    intro.value = open && welcomeStep.value === 'start' && animationsEnabled.value
    if (open && agentDiscovery.supported) void agentDiscovery.refresh()
    if (open && welcomeStep.value === 'voice') void voiceStep.look()
  },
  { immediate: true }
)
</script>

<template>
  <WelcomeIntro v-if="welcomeOpen && intro" :ready="true" @done="intro = false" />
  <DialogRoot :open="welcomeOpen" :modal="false" @update:open="onOpenChange">
    <DialogContent
      :class="ui.root()"
      data-test-id="welcome"
      @open-auto-focus="focusName"
      @keydown.tab.capture="loopTab"
      @interact-outside.prevent
    >
      <div ref="column" :key="welcomeStep" :class="ui.column()">
        <div :class="ui.top()">
          <div :class="ui.progress()" role="img" :aria-label="progress">
            <span :class="ui.progressFill()" :style="{ width: filled }" />
          </div>
          <button
            v-if="welcomeStep !== 'ready'"
            type="button"
            :class="ui.skip()"
            data-test-id="welcome-skip"
            @click="finish"
          >
            {{ welcome.skipSetup }}
          </button>
        </div>

        <WelcomeQuestion :ask="asked.ask" :more="asked.more" :said="said">
          <form v-if="welcomeStep === 'start'" :class="ui.name()" @submit.prevent="next">
            <input
              ref="nameInput"
              v-model="name"
              type="text"
              name="given-name"
              autocomplete="given-name"
              maxlength="40"
              :aria-label="welcome.namePlaceholder"
              :placeholder="welcome.namePlaceholder"
              :class="ui.input()"
              data-test-id="welcome-name"
            />
            <button
              type="submit"
              :class="ui.send()"
              :aria-label="welcome.continue"
              data-test-id="welcome-next"
            >
              <icon-hugeicons-arrow-up-02 :class="ui.sendIcon()" />
            </button>
          </form>

          <div
            v-else-if="choice"
            :class="ui.chips()"
            role="group"
            :aria-label="asked.ask"
            data-test-id="welcome-choices"
          >
            <button
              v-for="option in questions[choice]"
              :key="option.id"
              type="button"
              :class="ui.chip()"
              :data-selected="option.chosen"
              :aria-pressed="option.chosen"
              @click="pick(option.pick)"
            >
              {{ option.label }}
            </button>
          </div>

          <template v-else-if="welcomeStep === 'ai'">
            <ul :class="ui.options()" data-test-id="welcome-agents">
              <li
                v-for="agent in agents"
                :key="agent.id"
                :class="ui.option()"
                :data-selected="agent.state === 'connected'"
                :data-dim="agent.state === 'missing'"
              >
                <component
                  :is="agent.logo"
                  v-if="agent.logo"
                  :class="ui.optionLogo()"
                  aria-hidden="true"
                />
                <span :class="ui.optionText()">
                  <span :class="ui.optionTitle()">{{ agent.label }}</span>
                  <span :class="ui.optionHint()">{{ agent.status }}</span>
                </span>
                <span v-if="agent.state === 'connected'" :class="ui.works()">
                  <span :class="ui.worksDot()" />{{ welcome.agentConnected }}
                </span>
                <button
                  v-else-if="agent.state === 'ready' || agent.state === 'setup'"
                  type="button"
                  :class="ui.connect()"
                  data-test-id="welcome-connect"
                  @click="connectAgentFromWelcome"
                >
                  {{ welcome.agentConnect }}
                </button>
              </li>
            </ul>
            <div :class="ui.links()">
              <button
                type="button"
                :class="ui.link()"
                data-test-id="welcome-key"
                @click="connectAgentFromWelcome"
              >
                {{ welcome.useKey }}
              </button>
              <button type="button" :class="ui.link()" data-test-id="welcome-mcp" @click="showMCP">
                {{ welcome.connectMCP }}
              </button>
            </div>
          </template>

          <template v-else-if="welcomeStep === 'ideas'">
            <div :class="ui.rows()" data-test-id="welcome-libraries">
              <LibraryList
                :libraries="ideas.libraries.value"
                place="welcome"
                @connect="ideas.connect"
                @turn="ideas.turn"
              />
            </div>
            <p :class="ui.hint()">{{ welcome.ideasHint }}</p>
          </template>

          <WelcomeStepClaude v-else-if="welcomeStep === 'claude'" />

          <template v-else-if="welcomeStep === 'voice'">
            <div
              v-if="voice.kind === 'choose'"
              role="radiogroup"
              :aria-label="welcome.voiceTitle"
              :class="ui.options()"
              data-test-id="welcome-models"
              @keydown.down.prevent="moveChoice(1)"
              @keydown.right.prevent="moveChoice(1)"
              @keydown.up.prevent="moveChoice(-1)"
              @keydown.left.prevent="moveChoice(-1)"
            >
              <button
                v-for="model in models"
                :key="model.id"
                type="button"
                role="radio"
                :aria-checked="chosen === model.id"
                :tabindex="chosen === model.id ? 0 : -1"
                :class="ui.option()"
                :data-selected="chosen === model.id"
                @click="chosen = model.id"
              >
                <span :class="ui.radio()" :data-selected="chosen === model.id">
                  <icon-hugeicons-tick-02 v-if="chosen === model.id" class="size-3" />
                </span>
                <span :class="ui.optionText()">
                  <span :class="ui.optionTitle()">
                    {{ model.name }}
                    <span v-if="model.recommended" :class="ui.badge()">{{
                      welcome.voiceRecommended
                    }}</span>
                  </span>
                  <span :class="ui.optionHint()">{{ model.hint }}</span>
                </span>
                <span :class="ui.optionMeta()">{{ model.size }}</span>
              </button>
            </div>

            <ul
              v-else-if="voice.kind === 'system' || voice.kind === 'installed'"
              :class="ui.options()"
              data-test-id="welcome-voice-found"
            >
              <li :class="ui.option()">
                <span :class="ui.optionIcon()"><icon-hugeicons-mic-01 class="size-4" /></span>
                <span :class="ui.optionText()">
                  <span :class="ui.optionTitle()">
                    {{ voice.kind === 'system' ? welcome.voiceSystemName : voice.model }}
                  </span>
                  <span :class="ui.optionHint()">
                    {{
                      voice.kind === 'installed'
                        ? welcome.voiceInstalledFrom({ app: voice.app })
                        : voice.installed
                          ? welcome.voiceSystemReady
                          : welcome.voiceSystemDownload
                    }}
                  </span>
                </span>
                <span v-if="voice.kind === 'installed' || voice.installed" :class="ui.works()">
                  <span :class="ui.worksDot()" />{{ welcome.voiceReady }}
                </span>
              </li>
              <li :class="ui.option()">
                <span :class="ui.optionIcon()"><icon-hugeicons-plug-01 class="size-4" /></span>
                <span :class="ui.optionText()">
                  <span :class="ui.optionTitle()">{{ welcome.voiceOther }}</span>
                  <span :class="ui.optionHint()">{{ welcome.voiceOtherHint }}</span>
                </span>
                <button
                  type="button"
                  :class="ui.connect()"
                  data-test-id="welcome-voice-other"
                  @click="chooseVoice"
                >
                  {{ welcome.voiceOtherChoose }}
                </button>
              </li>
            </ul>

            <p v-if="voice.kind !== 'choose'" :class="ui.tryIt()">
              <kbd :class="ui.key()">{{ welcome.spaceKey }}</kbd>
              {{ welcome.voiceTry }}
            </p>
            <!-- The chat's real field, where holding Space dictates. -->
            <div v-if="voice.kind !== 'choose'" :class="ui.composer()" data-slot="home-prompt">
              <ChatComposer status="ready" :placeholder="welcome.scenePlaceholder" />
            </div>
          </template>

          <WelcomeFirstDesign v-else @start="finish" />
        </WelcomeQuestion>

        <div v-if="welcomeStep !== 'start'" :class="ui.nav()">
          <button type="button" :class="ui.back()" data-test-id="welcome-back" @click="back">
            <icon-hugeicons-arrow-left-01 :class="ui.backIcon()" />
            {{ welcome.back }}
          </button>
          <button
            v-if="welcomeStep === 'ready'"
            type="button"
            :class="ui.later()"
            data-test-id="welcome-finish"
            @click="finish"
          >
            {{ welcome.readyHome }}
          </button>
          <template v-else-if="welcomeStep === 'voice' && voice.kind === 'choose'">
            <button type="button" :class="ui.later()" data-test-id="welcome-later" @click="next">
              {{ welcome.aiLater }}
            </button>
            <button
              type="button"
              :class="ui.primary()"
              data-test-id="welcome-download"
              @click="downloadAndNext"
            >
              {{ welcome.voiceDownload({ model: SPEECH_MODEL_NAMES[chosen ?? 'parakeet'] }) }}
            </button>
          </template>
          <template v-else>
            <button
              v-if="canWait"
              type="button"
              :class="ui.later()"
              data-test-id="welcome-later"
              @click="next"
            >
              {{ welcome.aiLater }}
            </button>
            <button
              v-if="!choice || !canWait"
              type="button"
              :class="ui.primary()"
              data-test-id="welcome-next"
              @click="proceed"
            >
              {{ welcome.continue }}
            </button>
          </template>
        </div>
      </div>

      <WelcomeScene
        :step="welcomeStep"
        :name="shownName"
        :agents="agents.map((agent) => agent.label)"
        :team-size="profile.teamSize"
      />
    </DialogContent>
  </DialogRoot>
</template>
