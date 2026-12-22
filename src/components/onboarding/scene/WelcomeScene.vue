<script setup lang="ts">
import { compact } from 'es-toolkit'
import { computed, useTemplateRef, type Component } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import { useI18n } from '@kalka/vue'

import { useCollabIdentity } from '@/app/collab/identity'
import type { WelcomeStep } from '@/app/onboarding/welcome'
import { DEFAULT_CALLSIGN } from '@/app/presence/callsigns'
import type { OnboardingTeamSize } from '@/app/settings/preferences/store'
import BrandMark from '@/components/brand/BrandMark.vue'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import ChatComposer from '@/components/chat/ChatComposer.vue'
import { PEER_COLORS } from '@/constants'
import { welcomeScene } from '@/theme/onboarding'

import { useSceneClock } from './useSceneClock'
import WelcomeCursor from './WelcomeCursor.vue'
import WelcomeFoundScreens from './WelcomeFoundScreens.vue'
import WelcomeHeard from './WelcomeHeard.vue'
import WelcomeSite from './WelcomeSite.vue'

/**
 * The welcome's illustration: a corner of Kalka, its agent's conversation beside the canvas,
 * playing what each step talks about on the page of a furniture workshop. The page is written
 * section by section, its title turns green, several agents share it, screens are found, a photo
 * grows as asked by voice. On the voice step the field is the chat's real one, where holding
 * Space dictates.
 */
const {
  step,
  name,
  agents,
  job = null,
  team = null,
  teamSize = null
} = defineProps<{
  step: WelcomeStep
  /** The person's name as typed so far, or their placeholder name. */
  name: string
  /** The agents Kalka works with, which the AI step shows at work together. */
  agents: { name: string; logo: Component | null }[]
  job?: string | null
  team?: string | null
  teamSize?: OnboardingTeamSize | null
}>()

const { welcome } = useI18n()
const ui = welcomeScene()
/** Kalka's own agent, in the terracotta of the mark it wears, then the others beside it. */
const AGENT_COLORS = ['#c4602f', '#5b5bd6', '#2b6fd6'] as const
/** The model the field names, as an example of who answers. */
const MODEL = 'Opus 5.6'

type View = 'build' | 'about' | 'edit' | 'agents' | 'ideas' | 'voice'
const VIEWS: Partial<Record<WelcomeStep, View>> = {
  about: 'about',
  source: 'edit',
  ai: 'agents',
  ideas: 'ideas',
  voice: 'voice'
}
const view = computed<View>(() => VIEWS[step] ?? 'build')

// ---- The story's clock

/** How long each story lasts before it plays again, and the moment that tells it when still. */
const STORIES: Record<View, { loop: number; still: number }> = {
  build: { loop: 10_000, still: 7000 },
  about: { loop: 9600, still: 0 },
  edit: { loop: 7500, still: 5000 },
  agents: { loop: 9600, still: 0 },
  ideas: { loop: 8000, still: 7000 },
  voice: { loop: 9500, still: 7500 }
}
const time = useSceneClock(
  view,
  computed(() => STORIES[view.value].loop),
  computed(() => STORIES[view.value].still)
)
/** Whether `view` is playing and its story has reached `moment`. */
const reached = (story: View, moment: number) => view.value === story && time.value >= moment

/** The page's sections, each written in its turn. */
const SECTIONS = 4
const FIRST_SECTION = 1500
const SECTION = 1100
const BUILT = FIRST_SECTION + SECTIONS * SECTION
const sections = computed(() => {
  if (view.value !== 'build') return SECTIONS
  return Math.min(SECTIONS, Math.max(0, Math.ceil((time.value - FIRST_SECTION) / SECTION)))
})

const EDITED = 2000
const FOUND = 1700
const PICKED = 3600
/** The words are heard one by one, sent, then the photo grows. */
const HEARD = 700
const WORD = 380
const spoken = computed(() => welcome.value.sceneVoice.split(' '))
const sent = computed(() => HEARD + spoken.value.length * WORD + 700)
const enlarged = computed(() => reached('voice', sent.value + 1000))

// ---- The conversation

interface Line {
  id: string
  /** Said by the person rather than by the agent. */
  own?: boolean
  text: string
}

/** Each story's lines, with the moment each one is said. */
const lines = computed<Line[]>(() => {
  const say = welcome.value
  const answer = compact([job, team]).join(', ')
  const stories: Record<View, [number, Line][]> = {
    build: [
      [400, { id: 'prompt', own: true, text: say.scenePrompt }],
      [1000, { id: 'reply', text: say.sceneReply }],
      [BUILT + 300, { id: 'done', text: say.sceneDone }]
    ],
    about: [
      [0, { id: 'ask', text: say.sceneAsk({ name }) }],
      ...(answer ? [[0, { id: 'answer', own: true, text: answer }] as [number, Line]] : [])
    ],
    edit: [
      [600, { id: 'edit', own: true, text: say.sceneEdit }],
      [EDITED + 500, { id: 'edited', text: say.sceneEdited }]
    ],
    agents: [[0, { id: 'agents', text: say.sceneAgents }]],
    ideas: [
      [500, { id: 'idea', own: true, text: say.sceneIdea }],
      [FOUND, { id: 'found', text: say.sceneFound }]
    ],
    voice: [
      [0, { id: 'listening', text: say.sceneListening }],
      [sent.value, { id: 'said', own: true, text: say.sceneVoice }],
      [sent.value + 1400, { id: 'voiced', text: say.sceneVoiced }]
    ]
  }
  return stories[view.value].flatMap(([moment, line]) => (time.value >= moment ? [line] : []))
})

const field = useTemplateRef<InstanceType<typeof ChatComposer>>('field')
/** The words the story dictates, which leave the field to the person's own. */
const heard = computed(() => {
  if (!reached('voice', HEARD) || time.value >= sent.value || field.value?.draft()) return null
  return spoken.value.slice(0, Math.floor((time.value - HEARD) / WORD) + 1).join(' ')
})

/** The agents at work together: the last one waits for its screen to be looked at. */
const crew = computed(() =>
  agents.slice(0, AGENT_COLORS.length).map((agent, index, all) => ({
    ...agent,
    color: AGENT_COLORS[index] ?? AGENT_COLORS[0],
    note: index === all.length - 1 ? welcome.value.sceneToReview : welcome.value.sceneDrawing
  }))
)

// ---- Who is on the canvas

const identity = useCollabIdentity()
/** Teammates the about step shows beside the person, as many as their team allows. */
const TEAMMATES = ['Lina', 'Tom', 'Sam', 'Noor']
const TEAM_COLORS = PEER_COLORS.map(colorToCSS)
const TEAM_COUNT: Record<OnboardingTeamSize, number> = {
  solo: 0,
  small: 2,
  medium: 3,
  large: 4,
  larger: 4
}

type Point = readonly [x: number, y: number]
interface SceneCursor {
  id: string
  name: string
  color: string
  agent: boolean
  at: Point
}

/** A slow back and forth between two points of the page, so someone at rest still moves. */
function drift(from: Point, to: Point, period: number): Point {
  return Math.floor(time.value / period) % 2 === 0 ? from : to
}
function pebble(at: Point): SceneCursor {
  return { id: 'pebble', name: DEFAULT_CALLSIGN, color: AGENT_COLORS[0], agent: true, at }
}

/** Where Kalka's agent writes each section, and where the others of a crew or a team stand. */
const WRITING: readonly Point[] = [
  [150, 34],
  [300, 150],
  [230, 330],
  [250, 520]
]
const PLACES: readonly [Point, Point][] = [
  [
    [236, 212],
    [262, 196]
  ],
  [
    [330, 300],
    [350, 340]
  ],
  [
    [110, 350],
    [150, 390]
  ],
  [
    [200, 480],
    [240, 520]
  ]
]

const cursors = computed<SceneCursor[]>(() => {
  const you: SceneCursor = {
    id: 'you',
    name,
    color: colorToCSS(identity.color),
    agent: false,
    at: drift([360, 232], [330, 250], 2600)
  }
  const place = (index: number) => {
    const [from, to] = PLACES[index % PLACES.length]
    return drift(from, to, 2000 + index * 600)
  }
  switch (view.value) {
    case 'build': {
      const writing = WRITING[sections.value - 1]
      return writing && time.value < BUILT + 900 ? [you, pebble(writing)] : [you]
    }
    case 'about': {
      const count = teamSize ? TEAM_COUNT[teamSize] : 0
      const colors = TEAM_COLORS.filter((color) => color !== you.color)
      const mates = TEAMMATES.slice(0, count).map((mate, index) => ({
        id: mate,
        name: mate,
        color: colors[index % colors.length] ?? you.color,
        agent: false,
        at: place(count - 1 - index)
      }))
      return [you, ...mates]
    }
    case 'edit':
      return reached('edit', 1000) ? [you, pebble([240, 204])] : [you]
    case 'agents':
      return crew.value.map((agent, index) => ({
        id: agent.name,
        name: agent.name,
        color: agent.color,
        agent: true,
        at: place(index)
      }))
    case 'ideas':
      return [you, pebble(drift([260, 330], [230, 360], 2600))]
    case 'voice':
      return reached('voice', sent.value) ? [you, pebble([170, 330])] : [you]
  }
})
</script>

<template>
  <div :class="ui.root()" :aria-hidden="step !== 'voice'">
    <span :class="ui.brand()" aria-hidden="true">
      <BrandMark variant="micro" appearance="dark" decorative :class="ui.brandMark()" />
      Kalka
    </span>

    <!-- A corner of the app: the agent's conversation beside the canvas, past the picture's edge. -->
    <div :class="ui.window()" :inert="step !== 'voice'">
      <div :class="ui.panel()" data-slot="chat-card">
        <div :class="ui.agent()" aria-hidden="true">
          <AgentCreature :seed="DEFAULT_CALLSIGN" :class="ui.creature()" />
          <span :class="ui.agentName()">{{ DEFAULT_CALLSIGN }}</span>
          <icon-hugeicons-clock-01 :class="ui.agentTool()" />
          <icon-hugeicons-add-01 :class="ui.agentTool()" />
        </div>
        <div :class="ui.messages()" aria-hidden="true">
          <p v-for="line in lines" :key="line.id" :class="ui.line()" :data-own="line.own">
            {{ line.text }}
          </p>
          <ul v-if="view === 'agents'" :class="ui.crew()">
            <li v-for="agent in crew" :key="agent.name" :class="ui.member()">
              <component :is="agent.logo" v-if="agent.logo" :class="ui.memberLogo()" />
              <span :class="ui.memberName()">{{ agent.name }}</span>
              <span :class="ui.memberNote()">{{ agent.note }}</span>
            </li>
          </ul>
          <WelcomeFoundScreens v-if="reached('ideas', FOUND)" :chosen="time >= PICKED" />
        </div>
        <ChatComposer
          ref="field"
          status="ready"
          :placeholder="heard ? ' ' : welcome.scenePlaceholder"
        >
          <template v-if="heard" #about><WelcomeHeard :words="heard" /></template>
          <template #leading>
            <icon-hugeicons-image-add-02 :class="ui.fieldTool()" aria-hidden="true" />
          </template>
          <template #model>
            <span :class="ui.model()" aria-hidden="true">{{ MODEL }}</span>
          </template>
        </ChatComposer>
      </div>

      <div :class="ui.canvas()" aria-hidden="true">
        <div :class="ui.stage()">
          <span :class="ui.frameName()">{{ welcome.sceneFile }}</span>
          <div :class="ui.page()">
            <WelcomeSite :shown="sections" :green="reached('edit', EDITED)" :enlarged="enlarged" />
            <WelcomeCursor
              v-for="cursor in cursors"
              :key="cursor.id"
              :name="cursor.name"
              :color="cursor.color"
              :agent="cursor.agent"
              :x="cursor.at[0]"
              :y="cursor.at[1]"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
