<script setup lang="ts">
import type { UIMessage } from 'ai'
import { compact } from 'es-toolkit'
import { computed, type Component } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import type { Vector } from '@kalka/scene-graph/primitives'
import { useI18n } from '@kalka/vue'

import type { RunProgress } from '@/app/ai/chat/progress/live'
import { roomPicture, useAvatar } from '@/app/collab/avatar'
import { useCollabIdentity } from '@/app/collab/identity'
import type { WelcomeStep } from '@/app/onboarding/welcome'
import { DEFAULT_CALLSIGN } from '@/app/presence/callsigns'
import type { OnboardingTeamSize } from '@/app/settings/preferences/store'
import BrandMark from '@/components/brand/BrandMark.vue'
import AgentTabs from '@/components/chat/AgentTabs.vue'
import ChatAgentBanner from '@/components/chat/ChatAgentBanner.vue'
import ChatComposer from '@/components/chat/ChatComposer.vue'
import ChatMessage from '@/components/chat/ChatMessage.vue'
import ChatRunProgress from '@/components/chat/ChatRunProgress.vue'
import AvatarStack from '@/components/presence/AvatarStack.vue'
import type { PresencePersonRow } from '@/components/presence/rows'
import { PEER_COLORS } from '@/constants'
import { welcomeScene } from '@/theme/onboarding'

import { useSceneClock } from './useSceneClock'
import WelcomeCursor from './WelcomeCursor.vue'
import WelcomeDemoBoard from './WelcomeDemoBoard.vue'
import WelcomeFoundScreens from './WelcomeFoundScreens.vue'

/**
 * The welcome's illustration: a corner of Kalka, its agent panel beside the canvas, playing what
 * each step talks about. The panel's banner, messages, tool calls, progress and field are the
 * chat's own components, fed a conversation that unfolds in time: a page written section by
 * section, an edit, the person's answers, each agent in turn. On the voice step the field is the
 * real one, where holding Space dictates.
 */
const {
  step,
  name,
  agents = [],
  job = null,
  team = null,
  teamSize = null
} = defineProps<{
  step: WelcomeStep
  /** The person's name as typed so far, or their placeholder name. */
  name: string
  /** The agent the person will design with: Kalka's own until one is connected. */
  agent: { name: string; logo: Component | null }
  /** The agents Kalka works with, which the AI step shows at work in turn. */
  agents?: { name: string; logo: Component | null }[]
  job?: string | null
  team?: string | null
  teamSize?: OnboardingTeamSize | null
  source?: string | null
}>()

const { welcome } = useI18n()
const ui = welcomeScene()
/** Kalka's own agent shows in the first color agents take after the person's. */
const AGENT_COLOR = '#e68c00'
/** The demo board's own sections, in the order the agent writes them. */
const SECTIONS = ['Top', 'Hero', 'Lessons 1–3', 'Lessons 4–6', 'Keys to keep'] as const
type View = 'build' | 'about' | 'edit' | 'agents' | 'ideas' | 'voice'
const view = computed<View>(() => {
  if (step === 'about') return 'about'
  if (step === 'source') return 'edit'
  if (step === 'ai') return 'agents'
  if (step === 'ideas') return 'ideas'
  if (step === 'voice') return 'voice'
  return 'build'
})

// ---- The story's clock

/** When the prompt is sent, the reply starts, the first section starts, and each one takes. */
/** The voice step: words heard one by one, then the change made. */
const VOICE_LOOP = 8000
const HEARD = 600
const WORD = 260
const SEND = 500
const START = 900
const FIRST = 1300
const SECTION = 1500
const BUILT = FIRST + SECTIONS.length * SECTION
const BUILD_LOOP = BUILT + 3200
const BUILD_STILL = FIRST + 2 * SECTION + 700
/** The references step: what is asked, the screens found, then the one picked. */
const IDEAS_LOOP = 7000
const FOUND = 1700
const PICKED = 3600
const PEBBLE = { name: DEFAULT_CALLSIGN, logo: null }
const cast = computed(() => (agents.length > 0 ? agents : [PEBBLE]))

const loop = computed(() => {
  if (view.value === 'build') return BUILD_LOOP
  if (view.value === 'agents') return BUILD_LOOP
  if (view.value === 'edit') return 7000
  if (view.value === 'ideas') return IDEAS_LOOP
  return VOICE_LOOP
})
const still = computed(() => {
  if (view.value === 'build' || view.value === 'agents') return BUILD_STILL
  if (view.value === 'edit') return 4500
  if (view.value === 'ideas') return IDEAS_LOOP - 100
  return VOICE_LOOP - 100
})
const clock = useSceneClock(view, loop, still)
/** The time within the story, and the agent whose conversation the panel shows. */
const time = clock
const actor = computed(() => (view.value === 'agents' ? (cast.value[0] ?? PEBBLE) : PEBBLE))
/** When the page is done: sooner when several agents write it together. */
const built = computed(() => FIRST + Math.ceil(SECTIONS.length / crew.value) * SECTION)
/** How many agents write sections at once: all of them on the AI step, one elsewhere. */
const crew = computed(() => (view.value === 'agents' ? Math.min(3, cast.value.length) : 1))
const building = computed(() => view.value === 'build' || view.value === 'agents')

/** Sections finished so far; every one once the page is built. */
const sectionsDone = computed(() => {
  if (!building.value) return SECTIONS.length
  if (time.value < FIRST) return 0
  return Math.min(SECTIONS.length, Math.floor((time.value - FIRST) / SECTION) * crew.value)
})
const sectionsStarted = computed(() => {
  if (!building.value) return SECTIONS.length
  if (time.value < FIRST) return 0
  return Math.min(SECTIONS.length, (Math.floor((time.value - FIRST) / SECTION) + 1) * crew.value)
})

// ---- The conversation

function text(id: string, role: UIMessage['role'], value: string): UIMessage {
  return { id, role, parts: [{ type: 'text', text: value }] }
}

function call(
  id: string,
  tool: string,
  section: string,
  done: boolean
): UIMessage['parts'][number] {
  return {
    type: `tool-${tool}`,
    toolCallId: id,
    state: done ? 'output-available' : 'input-available',
    input: { name: section },
    ...(done ? { output: { ok: true } } : {})
  } as UIMessage['parts'][number]
}

const RUN = { startedAt: 0, finishedAt: 154_000, tokens: 21_800 }

/** The page's request and its finished reply, as the history above a later turn. */
function builtTurn(): UIMessage[] {
  return [
    text('prompt', 'user', welcome.value.scenePrompt),
    { ...text('reply', 'assistant', welcome.value.sceneDone), metadata: { run: RUN } }
  ]
}

const voiceSent = computed(() => HEARD + welcome.value.sceneVoice.split(' ').length * WORD + 400)
const voiceDone = computed(() => voiceSent.value + 1700)
const voiced = computed(() => view.value === 'voice' && time.value >= voiceDone.value)
const voicing = computed(
  () =>
    view.value === 'voice' && time.value >= voiceSent.value && time.value < voiceDone.value + 300
)
const editing = computed(() => view.value === 'edit' && time.value >= 1100 && time.value < 2900)
const edited = computed(() => view.value === 'edit' && time.value >= 2600)

const seeking = computed(() => view.value === 'ideas' && time.value >= 600 && time.value < FOUND)
const found = computed(() => view.value === 'ideas' && time.value >= FOUND)

const messages = computed<UIMessage[]>(() => {
  const t = time.value
  if (view.value === 'about') {
    const asked = text('ask', 'assistant', welcome.value.sceneAsk({ name }))
    const answer = compact([job, team]).join(', ')
    return answer ? [asked, text('answer', 'user', answer)] : [asked]
  }
  if (view.value === 'ideas') {
    const ask = text('ideas', 'user', welcome.value.sceneIdea)
    if (t < 600) return []
    return t < FOUND ? [ask] : [ask, text('found', 'assistant', welcome.value.sceneFound)]
  }
  if (view.value === 'voice') {
    const history = builtTurn()
    if (t < HEARD) return history
    const words = welcome.value.sceneVoice.split(' ')
    const heard = words.slice(0, Math.floor((t - HEARD) / WORD) + 1).join(' ')
    const said = text('voice', 'user', heard)
    if (t < voiceSent.value) return [...history, said]
    const parts: UIMessage['parts'] = [
      call('voice-strip', 'update_styles', 'Keys to keep', t >= voiceDone.value)
    ]
    if (t >= voiceDone.value + 300) parts.push({ type: 'text', text: welcome.value.sceneVoiced })
    return [...history, said, { id: 'voiced', role: 'assistant', parts }]
  }
  if (view.value === 'edit') {
    const history = builtTurn()
    if (t < 600) return history
    const ask = text('edit', 'user', welcome.value.sceneEdit)
    if (t < 1100) return [...history, ask]
    const parts: UIMessage['parts'] = [call('edit-hero', 'update_styles', 'Hero', t >= 2600)]
    if (t >= 2900) parts.push({ type: 'text', text: welcome.value.sceneEdited })
    return [...history, ask, { id: 'edited', role: 'assistant', parts }]
  }
  if (t < SEND) return []
  const prompt = text('prompt', 'user', welcome.value.scenePrompt)
  if (t < START) return [prompt]
  const parts: UIMessage['parts'] = [{ type: 'text', text: welcome.value.sceneReply }]
  for (let index = 0; index < sectionsStarted.value; index++)
    parts.push(
      call(`section-${index}`, 'write_html', SECTIONS[index] ?? '', index < sectionsDone.value)
    )
  const finished = t >= built.value + 300
  if (finished) parts.push({ type: 'text', text: welcome.value.sceneDone })
  return [
    prompt,
    { id: 'reply', role: 'assistant', parts, ...(finished ? { metadata: { run: RUN } } : {}) }
  ]
})

const working = computed(() => {
  if (editing.value || voicing.value || seeking.value) return true
  return building.value && time.value >= START && time.value < built.value + 300
})

const progress = computed<RunProgress | null>(() => {
  if (!working.value || seeking.value) return null
  if (view.value === 'edit' || view.value === 'voice')
    return {
      running: true,
      elapsed: (time.value - (view.value === 'voice' ? voiceSent.value : 1100)) * 4,
      tokens: null,
      sections: null,
      currentSection: null,
      phase: 'build',
      remaining: null,
      limitLeft: null
    }
  const elapsed = Math.round(((time.value - START) / (built.value - START)) * 150_000)
  const done = sectionsDone.value
  return {
    running: true,
    elapsed,
    tokens: Math.round(elapsed * 0.14),
    sections: SECTIONS.map((section, index) => ({
      name: section,
      height: 480,
      done: index < done
    })),
    currentSection: SECTIONS[done] ?? null,
    phase: 'build',
    remaining: done > 0 ? (SECTIONS.length - done) * 30_000 : null,
    limitLeft: null
  }
})

// ---- Who is on the canvas

const identity = useCollabIdentity()
const avatar = useAvatar()
const SELF_COLOR = colorToCSS(identity.color)
/** Teammates the about step shows beside the person, as many as their team allows. */
const TEAMMATES = ['Lina', 'Tom', 'Sam', 'Noor']
const TEAM_COUNT: Record<OnboardingTeamSize, number> = {
  solo: 0,
  small: 2,
  medium: 3,
  large: 4,
  larger: 4
}
const people = computed<PresencePersonRow[]>(() => {
  const self: PresencePersonRow = {
    name,
    color: identity.color,
    picture: avatar.url.value,
    agents: []
  }
  const others = TEAMMATES.slice(0, teamSize ? TEAM_COUNT[teamSize] : 0).map((person, index) => {
    const color = PEER_COLORS[(index + 3) % PEER_COLORS.length] ?? identity.color
    return { name: person, color, picture: roomPicture({ name: person, color }), agents: [] }
  })
  return [self, ...others]
})

/** Where each section of the demo board is, at the size the canvas shows it. */
const ANCHORS: [number, number][] = [
  [64, 40],
  [150, 100],
  [170, 250],
  [140, 455],
  [120, 655]
]
const AGENT_COLORS = ['#e68c00', '#7c5cff', '#2f9bea']
const anchor = (index: number, dx = 0, dy = 0): Vector => {
  const [x, y] = ANCHORS[Math.max(0, Math.min(ANCHORS.length - 1, index))] ?? [0, 0]
  return { x: x + dx, y: y + dy }
}
/** A slow back and forth between two points, so a person at rest still moves. */
function drift(a: [number, number], b: [number, number], period: number): Vector {
  const [x, y] = Math.floor(time.value / period) % 2 === 0 ? a : b
  return { x, y }
}

interface SceneCursor {
  id: string
  name: string
  color: string
  agent: boolean
  x: number
  y: number
}

const cursors = computed<SceneCursor[]>(() => {
  const t = time.value
  const you = (at: Vector): SceneCursor => ({
    id: 'you',
    name,
    color: SELF_COLOR,
    agent: false,
    ...at
  })
  const kalka = (at: Vector, label = DEFAULT_CALLSIGN, index = 0): SceneCursor => ({
    id: `agent-${index}`,
    name: label,
    color: AGENT_COLORS[index % AGENT_COLORS.length] ?? AGENT_COLOR,
    agent: true,
    ...at
  })
  if (view.value === 'build') {
    const list = [you(drift([250, 180], [235, 300], 2600))]
    if (t >= FIRST && t < built.value) list.push(kalka(anchor(sectionsStarted.value - 1, 40, 30)))
    return list
  }
  if (view.value === 'about')
    return [
      you(drift([250, 170], [220, 140], 2400)),
      ...people.value.slice(1, 3).map((person, index) => ({
        id: `mate-${index}`,
        name: person.name,
        color: colorToCSS(person.color),
        agent: false,
        ...drift(
          index === 0 ? [90, 300] : [200, 480],
          index === 0 ? [140, 340] : [160, 520],
          2000 + index * 700
        )
      }))
    ]
  if (view.value === 'edit') {
    const list = [you(t < 300 ? { x: 260, y: 300 } : { x: 120, y: 112 })]
    if (t >= 1100 && t < 3400) list.push(kalka({ x: 210, y: 90 }))
    return list
  }
  if (view.value === 'agents') {
    if (t < FIRST || t >= built.value) return []
    // Each agent writes its own section, the others alongside.
    return cast.value
      .slice(0, 3)
      .map((agent, index) =>
        kalka(
          anchor(sectionsStarted.value - crew.value + index, 30 + index * 20, 30),
          agent.name,
          index
        )
      )
  }
  const list = [you(drift([250, 300], [230, 340], 2600))]
  if (view.value === 'ideas') return list
  if (t >= voiceSent.value && t < voiceDone.value + 600) list.push(kalka(anchor(4, 60, 20)))
  return list
})

// ---- The camera, which follows what is happening

/** The canvas point the view centers on, at the zoom it shows it; null for the whole board. */
const focus = computed<{ x: number; y: number; zoom: number } | null>(() => {
  const t = time.value
  if (view.value === 'build' || view.value === 'agents') {
    if (t < FIRST || t >= built.value) return null
    const index = sectionsStarted.value - crew.value + Math.floor(crew.value / 2)
    return { ...anchor(index, 60, 40), zoom: crew.value > 1 ? 1.15 : 1.45 }
  }
  if (view.value === 'edit') return t >= 300 && t < 3800 ? { x: 170, y: 110, zoom: 1.7 } : null
  if (view.value === 'about') return { x: 190, y: 330, zoom: 1.1 }
  if (view.value === 'voice' && t >= HEARD && t < voiceDone.value + 1500)
    return { ...anchor(4, 110, 10), zoom: 1.5 }
  return null
})
/** Where the canvas's middle is, in the stage's own pixels. */
const CAMERA_CENTER = { x: 260, y: 300 }
const camera = computed(() => {
  const at = focus.value
  if (!at) return 'translate(0px, 0px) scale(1)'
  const x = CAMERA_CENTER.x - at.x * at.zoom
  const y = CAMERA_CENTER.y - at.y * at.zoom
  return `translate(${x}px, ${y}px) scale(${at.zoom})`
})

/** The agents at work in the panel's tabs: the main chat, then each one named with @. */
const tabs = computed(() =>
  cast.value.slice(0, 3).map((agent, index) => ({
    name: index === 0 ? null : agent.name,
    label: agent.name,
    color: AGENT_COLORS[index % AGENT_COLORS.length] ?? AGENT_COLOR,
    state: working.value ? ('working' as const) : ('ready' as const),
    note: ''
  }))
)
</script>

<template>
  <div :class="ui.root()" :aria-hidden="step !== 'voice'">
    <span :class="ui.brand()" aria-hidden="true">
      <BrandMark variant="micro" appearance="dark" decorative :class="ui.brandMark()" />
      Kalka
    </span>

    <!-- A corner of the app: the agent panel beside the canvas, past the edge of the picture. -->
    <div :class="ui.window()" :inert="step !== 'voice'">
      <div :class="ui.panel()">
        <AgentTabs v-if="view === 'agents' && tabs.length > 1" :tabs="tabs" :selected="null" />
        <div class="chat-sky">
          <ChatAgentBanner
            :name="actor.name"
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
          <WelcomeFoundScreens v-if="found" :chosen="time >= PICKED" />
        </div>
        <ChatRunProgress v-if="progress" :progress="progress" />
        <ChatComposer :status="working ? 'streaming' : 'ready'" />
      </div>

      <div :class="ui.canvas()" aria-hidden="true">
        <div :class="ui.canvasTop()">
          <span :class="ui.frameName()">{{ welcome.sceneFile }}</span>
          <AvatarStack :people="people" :max="5" />
        </div>
        <div :class="ui.stage()" :style="{ transform: camera }">
          <WelcomeDemoBoard
            :class="ui.page()"
            :shown="sectionsDone"
            :edited="edited"
            :voiced="voiced"
          />
          <div :class="ui.cursors()">
            <WelcomeCursor
              v-for="cursor in cursors"
              :key="cursor.id"
              :name="cursor.name"
              :color="cursor.color"
              :agent="cursor.agent"
              :x="cursor.x"
              :y="cursor.y"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
