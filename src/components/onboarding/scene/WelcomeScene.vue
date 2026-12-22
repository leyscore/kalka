<script setup lang="ts">
import { computed } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'

import { useCollabIdentity } from '@/app/collab/identity'
import type { WelcomeStep } from '@/app/onboarding/welcome'
import { DEFAULT_CALLSIGN } from '@/app/presence/callsigns'
import type { OnboardingTeamSize } from '@/app/settings/preferences/store'
import { PEER_COLORS } from '@/constants'
import { welcomeScene } from '@/theme/onboarding'

import { useSceneClock } from './useSceneClock'
import WelcomeCursor from './WelcomeCursor.vue'
import WelcomeFoundScreens from './WelcomeFoundScreens.vue'
import WelcomeSite from './WelcomeSite.vue'

/**
 * Beside the conversation, what comes of it: the page of a furniture workshop, on the
 * kalka.design sky, and whoever works on it. The page is written section by section, teammates
 * join, its title turns green, several agents share it, screens are found, a photo grows.
 */
const {
  step,
  name,
  agents,
  teamSize = null
} = defineProps<{
  step: WelcomeStep
  /** The person's name as typed so far, or their placeholder name. */
  name: string
  /** The agents Kalka works with, which the AI step shows at work together. */
  agents: string[]
  teamSize?: OnboardingTeamSize | null
}>()

const ui = welcomeScene()
/** Kalka's own agent, in the terracotta of the mark it wears, then the others beside it. */
const AGENT_COLORS = ['#c4602f', '#5b5bd6', '#2b6fd6'] as const

type View = 'build' | 'team' | 'edit' | 'agents' | 'ideas' | 'voice'
const VIEWS: Partial<Record<WelcomeStep, View>> = {
  team: 'team',
  source: 'edit',
  ai: 'agents',
  claude: 'agents',
  ideas: 'ideas',
  voice: 'voice'
}
const view = computed<View>(() => VIEWS[step] ?? 'build')

/** How long each story lasts before it plays again, and the moment that tells it when still. */
const STORIES: Record<View, { loop: number; still: number }> = {
  build: { loop: 14_000, still: 7000 },
  team: { loop: 9600, still: 0 },
  edit: { loop: 7500, still: 5000 },
  agents: { loop: 9600, still: 5000 },
  ideas: { loop: 8000, still: 7000 },
  voice: { loop: 7500, still: 5000 }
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
const FIRST_SECTION = 500
const SECTION = 1100
const BUILT = FIRST_SECTION + SECTIONS * SECTION
const sections = computed(() => {
  if (view.value !== 'build') return SECTIONS
  return Math.min(SECTIONS, Math.max(0, Math.ceil((time.value - FIRST_SECTION) / SECTION)))
})

const EDITED = 2000
const FOUND = 1200
const PICKED = 3600
const ENLARGED = 2200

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
      return writing && time.value < BUILT + 900
        ? [you, pebble(writing)]
        : [you, pebble([190, 392])]
    }
    case 'team': {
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
      return agents.slice(0, AGENT_COLORS.length).map((agent, index) => ({
        id: agent,
        name: agent,
        color: AGENT_COLORS[index] ?? AGENT_COLORS[0],
        agent: true,
        at: place(index)
      }))
    case 'ideas':
      return [you, pebble(drift([260, 330], [230, 360], 2600))]
    case 'voice':
      return reached('voice', ENLARGED - 900) ? [you, pebble([170, 330])] : [you]
  }
})
</script>

<template>
  <div :class="ui.root()" inert aria-hidden="true">
    <div :class="ui.stage()">
      <div :class="ui.page()">
        <WelcomeSite
          :shown="sections"
          :green="reached('edit', EDITED) || reached('agents', EDITED)"
          :enlarged="reached('voice', ENLARGED)"
        />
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
    <div v-if="reached('ideas', FOUND)" :class="ui.found()">
      <WelcomeFoundScreens :chosen="time >= PICKED" />
    </div>
  </div>
</template>
