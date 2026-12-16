<script setup lang="ts">
import { DialogContent, DialogDescription, DialogRoot, DialogTitle } from 'reka-ui'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch, type Component } from 'vue'
import IconClaudeCode from '~icons/ai/claudecode-color'
import IconCodex from '~icons/ai/codex-color'
import IconGeminiCLI from '~icons/ai/geminicli-color'
import IconMarketing from '~icons/hugeicons/megaphone-01'
import IconOther from '~icons/hugeicons/more-horizontal'
import IconStudent from '~icons/hugeicons/mortarboard-01'
import IconProduct from '~icons/hugeicons/package'
import IconDesigner from '~icons/hugeicons/pen-tool-03'
import IconFounder from '~icons/hugeicons/rocket-01'
import IconDeveloper from '~icons/hugeicons/source-code'

import { ACP_AGENTS } from '@kalka/core/constants'
import { useI18n } from '@kalka/vue'

import { agentDiscovery } from '@/app/ai/agents/discovery'
import { downloadedShare } from '@/app/ai/dictation/download'
import type { SpeechModelID } from '@/app/ai/dictation/system'
import { aiModelSettings } from '@/app/ai/models/store'
import { useCollabIdentity } from '@/app/collab/identity'
import { playWelcomeCue, welcomeSound } from '@/app/onboarding/sound'
import { useWelcomeVoice } from '@/app/onboarding/voice'
import {
  closeWelcome,
  connectAgentFromWelcome,
  nextWelcomeStep,
  previousWelcomeStep,
  WELCOME_QUESTIONS,
  welcomeMounted,
  welcomeOpen,
  welcomeStep,
  welcomeStepIndex
} from '@/app/onboarding/welcome'
import {
  appPreferences,
  ONBOARDING_JOBS,
  ONBOARDING_TEAM_SIZES,
  updateOnboardingProfile,
  type OnboardingJob,
  type OnboardingTeamSize
} from '@/app/settings/preferences/store'
import { animationsEnabled } from '@/app/shell/motion'
import Tip from '@/components/ui/overlay/Tip.vue'
import { IS_TAURI } from '@/constants'
import { welcomeScreen } from '@/theme/onboarding'

import WelcomeScene from './scene/WelcomeScene.vue'
import WelcomeIntro from './WelcomeIntro.vue'
import WelcomeStepClaude from './WelcomeStepClaude.vue'

const { welcome, locale } = useI18n()
const identity = useCollabIdentity()
const ui = welcomeScreen()
const nameInput = useTemplateRef<HTMLInputElement>('nameInput')
const name = ref(identity.hasChosenName.value ? identity.name.value : '')
const profile = computed(() => appPreferences.value.onboarding.profile)
const shownName = computed(() => name.value.trim() || identity.guestName)

const stepIndex = computed(() => welcomeStepIndex(welcomeStep.value))
/** The step the progress shows: the MCP screen belongs to the AI step. */
const progressStep = computed(() =>
  welcomeStep.value === 'claude'
    ? welcomeStepIndex('ai') + 1
    : Math.min(stepIndex.value + 1, WELCOME_QUESTIONS)
)
const progress = computed(() =>
  welcome.value.stepOf({ current: progressStep.value, total: WELCOME_QUESTIONS })
)

const JOB_ICONS: Record<OnboardingJob, Component> = {
  designer: IconDesigner,
  developer: IconDeveloper,
  product: IconProduct,
  founder: IconFounder,
  marketing: IconMarketing,
  student: IconStudent,
  other: IconOther
}
const jobs = computed(() => {
  const w = welcome.value
  const labels: Record<OnboardingJob, string> = {
    designer: w.jobDesigner,
    developer: w.jobDeveloper,
    product: w.jobProduct,
    founder: w.jobFounder,
    marketing: w.jobMarketing,
    student: w.jobStudent,
    other: w.jobOther
  }
  return ONBOARDING_JOBS.map((id) => ({ id, label: labels[id], icon: JOB_ICONS[id] }))
})
const teamSizes = computed(() => {
  const w = welcome.value
  const labels: Record<OnboardingTeamSize, string> = {
    solo: w.teamSolo,
    small: w.teamSmall,
    medium: w.teamMedium,
    large: w.teamLarge,
    larger: w.teamLarger
  }
  return ONBOARDING_TEAM_SIZES.map((id) => ({ id, label: labels[id] }))
})
const jobLabel = computed(() => jobs.value.find((job) => job.id === profile.value.job)?.label)

/** A second click on the chosen answer takes it back: every answer stays optional. */
function pickJob(job: OnboardingJob): void {
  updateOnboardingProfile({ job: profile.value.job === job ? null : job })
  playWelcomeCue('pick')
}
function pickTeamSize(teamSize: OnboardingTeamSize): void {
  updateOnboardingProfile({ teamSize: profile.value.teamSize === teamSize ? null : teamSize })
  playWelcomeCue('pick')
}

// ---- Agents

/** Each agent's own logo, in its colours, before its name. */
const AGENT_LOGOS: Record<string, Component> = {
  'claude-code': IconClaudeCode,
  codex: IconCodex,
  'gemini-cli': IconGeminiCLI
}
type AgentState = 'connected' | 'ready' | 'setup' | 'missing' | 'looking' | 'desktop'

/** What the welcome knows of each agent this computer could run. */
const agents = computed(() => {
  const w = welcome.value
  const found = new Map(agentDiscovery.agents.value.map((agent) => [agent.definition.id, agent]))
  const connected = new Set(aiModelSettings.value.connections.map((item) => item.providerID))
  return ACP_AGENTS.map((definition) => {
    let state: AgentState = 'desktop'
    if (connected.has(`acp:${definition.id}`)) state = 'connected'
    else if (agentDiscovery.supported) {
      const agent = found.get(definition.id)
      if (!agentDiscovery.checked.value || !agent) state = 'looking'
      else if (agent.status === 'available') state = 'ready'
      else if (agent.status === 'needs-adapter') state = 'setup'
      else state = 'missing'
    }
    const status = {
      connected: w.agentConnected,
      looking: w.agentLooking,
      ready: w.agentReady,
      setup: w.agentSetup,
      missing: w.agentMissing,
      desktop: w.agentDesktop
    }[state]
    return {
      id: definition.id,
      label: definition.name,
      status,
      state,
      logo: AGENT_LOGOS[definition.id] ?? null
    }
  })
})
const connectedAgents = computed(() => agents.value.filter((agent) => agent.state === 'connected'))
/** The agent the illustration shows: the one connected or found first, or Kalka's own. */
const sceneAgent = computed(() => {
  const agent =
    connectedAgents.value[0] ??
    agents.value.find((item) => item.state === 'ready' || item.state === 'setup')
  return agent ? { name: agent.label, logo: agent.logo } : { name: 'Kalka', logo: null }
})

// ---- Voice

const language = computed(() => locale.value)
const voiceStep = useWelcomeVoice(language)
const { voice, chosen } = voiceStep
const download = voiceStep.progress

const MODEL_NAMES: Record<SpeechModelID, string> = {
  parakeet: 'Parakeet',
  'whisper-turbo': 'Whisper Turbo',
  'whisper-small': 'Whisper Small',
  'whisper-base': 'Whisper Base'
}
/** About how much each model downloads, in megabytes, as the catalog states it. */
const MODEL_SIZES: Record<SpeechModelID, number> = {
  parakeet: 356,
  'whisper-turbo': 574,
  'whisper-small': 190,
  'whisper-base': 60
}
const models = computed(() => {
  const current = voice.value
  if (current.kind !== 'choose') return []
  const w = welcome.value
  const hints: Record<SpeechModelID, string> = {
    parakeet: w.modelParakeet,
    'whisper-turbo': w.modelWhisperTurbo,
    'whisper-small': w.modelWhisperSmall,
    'whisper-base': w.modelWhisperBase
  }
  return current.models.map((id, index) => ({
    id,
    name: MODEL_NAMES[id],
    hint: hints[id],
    size: w.voiceSize({ size: MODEL_SIZES[id] }),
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
const downloadText = computed(() => {
  const current = download.value
  if (!current) return null
  if (current.status === 'failed') return welcome.value.voiceFailed
  return welcome.value.voiceProgress({
    model: MODEL_NAMES[current.id],
    percent: Math.round(downloadedShare(current) * 100)
  })
})
const voiceSummary = computed(() => {
  const current = voice.value
  if (downloadText.value) return downloadText.value
  if (current.kind === 'system') return welcome.value.voiceSystemName
  if (current.kind === 'installed') return `${current.model}, ${current.app}`
  return welcome.value.summaryNone
})

/** Arrow keys move the choice among the models, as in any radio group. */
function moveChoice(offset: number): void {
  const list = models.value
  const index = list.findIndex((model) => model.id === chosen.value)
  const next = list[(index + offset + list.length) % list.length]
  if (next) chosen.value = next.id
}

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

async function downloadAndNext(): Promise<void> {
  await voiceStep.download()
  next()
}

function back(): void {
  keepAnswers()
  const step = previousWelcomeStep(welcomeStep.value)
  if (step) welcomeStep.value = step
}

function finish(): void {
  keepAnswers()
  closeWelcome()
}

function showMCP(): void {
  keepAnswers()
  welcomeStep.value = 'claude'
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
  playWelcomeCue('step')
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

/** The opening plays once per launch of the welcome, unless motion is reduced. */
const intro = ref(false)
watch(
  welcomeOpen,
  (open) => {
    intro.value = open && animationsEnabled.value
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
      @interact-outside.prevent
    >
      <WelcomeScene :step="welcomeStep" :name="shownName" :agent="sceneAgent" :job="jobLabel" />

      <div ref="column" :key="welcomeStep" :class="ui.column()">
        <div :class="ui.top()">
          <div
            v-if="WELCOME_QUESTIONS > 1"
            :class="ui.progress()"
            role="img"
            :aria-label="progress"
          >
            <span
              v-for="index in WELCOME_QUESTIONS"
              :key="index"
              :class="ui.progressStep()"
              :data-done="index <= progressStep"
            />
          </div>
          <span v-if="WELCOME_QUESTIONS > 1" :class="ui.progressText()" aria-hidden="true">{{
            progress
          }}</span>
          <Tip :label="welcomeSound ? welcome.soundOff : welcome.soundOn">
            <button
              type="button"
              :class="ui.sound()"
              :aria-label="welcomeSound ? welcome.soundOff : welcome.soundOn"
              :aria-pressed="welcomeSound"
              data-test-id="welcome-sound"
              @click="welcomeSound = !welcomeSound"
            >
              <icon-hugeicons-volume-high v-if="welcomeSound" class="size-4" />
              <icon-hugeicons-volume-off v-else class="size-4" />
            </button>
          </Tip>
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

        <form v-if="welcomeStep === 'start'" class="contents" @submit.prevent="next">
          <div :class="ui.heading()">
            <DialogTitle :class="ui.title()">{{ welcome.heroTitle }}</DialogTitle>
            <DialogDescription :class="ui.intro()">{{ welcome.intro }}</DialogDescription>
          </div>
          <div :class="ui.field()">
            <label for="welcome-name" :class="ui.label()">{{ welcome.nameLabel }}</label>
            <input
              id="welcome-name"
              ref="nameInput"
              v-model="name"
              type="text"
              name="given-name"
              autocomplete="given-name"
              maxlength="40"
              :placeholder="welcome.namePlaceholder"
              :class="ui.input()"
              data-test-id="welcome-name"
            />
            <p :class="ui.hint()">{{ welcome.nameHint }}</p>
          </div>
          <div :class="ui.nav()">
            <button
              type="submit"
              :class="ui.primary()"
              data-alone="true"
              data-test-id="welcome-next"
            >
              {{ nextWelcomeStep('start') ? welcome.continue : welcome.startDesigning }}
            </button>
          </div>
        </form>

        <template v-else-if="welcomeStep === 'about'">
          <div :class="ui.heading()">
            <DialogTitle tabindex="-1" :class="ui.title()">
              {{ name.trim() ? welcome.aboutGreeting({ name: name.trim() }) : welcome.aboutTitle }}
            </DialogTitle>
            <DialogDescription :class="ui.intro()">{{ welcome.aboutIntro }}</DialogDescription>
          </div>
          <div :class="ui.group()" role="group" aria-labelledby="welcome-job">
            <span id="welcome-job" :class="ui.label()">{{ welcome.jobLabel }}</span>
            <div :class="ui.tiles()">
              <button
                v-for="job in jobs"
                :key="job.id"
                type="button"
                :class="ui.tile()"
                :data-selected="profile.job === job.id"
                :aria-pressed="profile.job === job.id"
                @click="pickJob(job.id)"
              >
                <span v-if="profile.job === job.id" :class="ui.check({ class: ui.tileCheck() })">
                  <icon-hugeicons-tick-02 class="size-3" />
                </span>
                <component :is="job.icon" :class="ui.tileIcon()" aria-hidden="true" />
                {{ job.label }}
              </button>
            </div>
          </div>
          <div :class="ui.group()" role="group" aria-labelledby="welcome-team">
            <span id="welcome-team" :class="ui.label()">{{ welcome.teamSizeLabel }}</span>
            <div :class="ui.chips()">
              <button
                v-for="size in teamSizes"
                :key="size.id"
                type="button"
                :class="ui.chip()"
                :data-selected="profile.teamSize === size.id"
                :aria-pressed="profile.teamSize === size.id"
                @click="pickTeamSize(size.id)"
              >
                {{ size.label }}
              </button>
            </div>
          </div>
        </template>

        <template v-else-if="welcomeStep === 'ai'">
          <div :class="ui.heading()">
            <DialogTitle tabindex="-1" :class="ui.title()">{{ welcome.aiTitle }}</DialogTitle>
            <DialogDescription :class="ui.intro()">{{ welcome.aiIntro }}</DialogDescription>
          </div>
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
              <span v-if="agent.state === 'connected'" :class="ui.check()">
                <icon-hugeicons-tick-02 class="size-3" />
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
          <button type="button" :class="ui.link()" data-test-id="welcome-mcp" @click="showMCP">
            {{ welcome.connectMCP }}
          </button>
        </template>

        <template v-else-if="welcomeStep === 'claude'">
          <div :class="ui.heading()">
            <DialogTitle tabindex="-1" :class="ui.title()">{{ welcome.claudeTitle }}</DialogTitle>
            <DialogDescription :class="ui.intro()">{{ welcome.claudeIntro }}</DialogDescription>
          </div>
          <div :class="ui.claude()"><WelcomeStepClaude /></div>
        </template>

        <template v-else-if="welcomeStep === 'voice'">
          <div :class="ui.heading()">
            <DialogTitle tabindex="-1" :class="ui.title()">{{ welcome.voiceTitle }}</DialogTitle>
            <DialogDescription :class="ui.intro()">{{ voiceIntro }}</DialogDescription>
          </div>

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

          <div
            v-else-if="voice.kind === 'system' || voice.kind === 'installed'"
            :class="ui.found()"
            data-test-id="welcome-voice-found"
          >
            <span :class="ui.foundIcon()"><icon-hugeicons-mic-01 class="size-4" /></span>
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
            <span :class="ui.foundCheck()"><icon-hugeicons-tick-02 class="size-3" /></span>
          </div>

          <p v-if="voice.kind !== 'choose'" :class="ui.tryIt()">
            <kbd :class="ui.key()">{{ welcome.spaceKey }}</kbd>
            {{ welcome.voiceTry }}
          </p>
        </template>

        <template v-else>
          <div :class="ui.heading()">
            <DialogTitle tabindex="-1" :class="ui.title()">
              {{
                name.trim() ? welcome.readyTitleNamed({ name: name.trim() }) : welcome.readyTitle
              }}
            </DialogTitle>
            <DialogDescription :class="ui.intro()">
              {{ downloading ? welcome.readyIntroDownloading : welcome.readyIntro }}
            </DialogDescription>
          </div>
          <dl :class="ui.summary()" data-test-id="welcome-summary">
            <div :class="ui.summaryRow()">
              <dt :class="ui.summaryLabel()">{{ welcome.summaryYou }}</dt>
              <dd :class="ui.summaryValue()">{{ jobLabel ?? welcome.summaryNone }}</dd>
            </div>
            <div :class="ui.summaryRow()">
              <dt :class="ui.summaryLabel()">{{ welcome.summaryAgents }}</dt>
              <dd :class="ui.summaryValue()">
                <template v-if="connectedAgents.length > 0">
                  <component
                    :is="agent.logo"
                    v-for="agent in connectedAgents"
                    :key="agent.id"
                    class="size-4"
                    aria-hidden="true"
                  />
                  {{ connectedAgents.map((agent) => agent.label).join(', ') }}
                </template>
                <template v-else>{{
                  IS_TAURI ? welcome.summaryNone : welcome.agentDesktop
                }}</template>
              </dd>
            </div>
            <div v-if="IS_TAURI" :class="ui.summaryRow()">
              <dt :class="ui.summaryLabel()">{{ welcome.summaryVoice }}</dt>
              <dd :class="ui.summaryValue()">
                <span v-if="downloading && download" :class="ui.progressBar()">
                  <span
                    :class="ui.progressFill()"
                    :style="{ width: `${downloadedShare(download) * 100}%` }"
                  />
                </span>
                {{ voiceSummary }}
              </dd>
            </div>
          </dl>
        </template>

        <div v-if="welcomeStep !== 'start'" :class="ui.nav()">
          <Tip :label="welcome.back">
            <button
              type="button"
              :class="ui.back()"
              :aria-label="welcome.back"
              data-test-id="welcome-back"
              @click="welcomeStep === 'claude' ? (welcomeStep = 'ai') : back()"
            >
              <icon-hugeicons-arrow-left-01 class="size-4" />
            </button>
          </Tip>
          <template v-if="welcomeStep === 'voice' && voice.kind === 'choose'">
            <button type="button" :class="ui.later()" data-test-id="welcome-later" @click="next">
              {{ welcome.aiLater }}
            </button>
            <button
              type="button"
              :class="ui.primary()"
              data-test-id="welcome-download"
              @click="downloadAndNext"
            >
              {{ welcome.voiceDownload({ model: MODEL_NAMES[chosen ?? 'parakeet'] }) }}
            </button>
          </template>
          <template v-else-if="welcomeStep === 'ready'">
            <button
              type="button"
              :class="ui.primary()"
              data-alone="true"
              data-test-id="welcome-finish"
              @click="finish"
            >
              {{ welcome.startDesigning }}
            </button>
          </template>
          <template v-else>
            <button
              v-if="welcomeStep === 'ai' || welcomeStep === 'voice'"
              type="button"
              :class="ui.later()"
              data-test-id="welcome-later"
              @click="next"
            >
              {{ welcome.aiLater }}
            </button>
            <button
              type="button"
              :class="ui.primary()"
              :data-alone="welcomeStep === 'about' || welcomeStep === 'claude'"
              data-test-id="welcome-next"
              @click="
                welcomeStep === 'claude' ? (welcomeStep = nextWelcomeStep('ai') ?? 'ready') : next()
              "
            >
              {{ welcome.continue }}
            </button>
          </template>
        </div>
      </div>
    </DialogContent>
  </DialogRoot>
</template>
