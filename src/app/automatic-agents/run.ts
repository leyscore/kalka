import { until } from '@vueuse/core'
import { partition } from 'es-toolkit'

import { agentsMessages } from '@kalka/vue'

import { sendShowing } from '@/app/ai/chat/presentation'
import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import { isACPProvider, isConfigured, isHarnessProvider } from '@/app/ai/chat/storage'
import {
  findTeamAgent,
  idleTeamAgent,
  isChatWorking,
  joinTeam,
  leaveTeam,
  maxTeam,
  shownAgent,
  teamOf
} from '@/app/ai/chat/team'
import { resolveTeamModel } from '@/app/ai/models/store'
import type { EditorStore } from '@/app/editor/active-store'
import { reviewTargets, startReview } from '@/app/review/run'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { toast } from '@/app/shell/ui'

import DRAWING_INSTRUCTIONS from './drawing.md?raw'
import type { AutomaticAgent } from './settings'

/** Work waiting for a place among the document's agents, one after the other. */
const lines = new WeakMap<EditorStore, Promise<void>>()

/** The frames a run is about: the one that is ready, or what the selection and the agents point at. */
function framesOf(store: EditorStore, frameId: string | undefined): string[] {
  if (frameId) return [frameId]
  const targets = reviewTargets(store)
  if (targets.length > 0) return targets
  const first = store.graph
    .getChildren(store.state.currentPageId)
    .find((node) => node.type === 'FRAME')
  return first ? [first.id] : []
}

/** An agent's task as the model reads it, with the frames it is about. */
export function agentTask(store: EditorStore, agent: AutomaticAgent, frames: readonly string[]) {
  const subjects = frames
    .map((id) => store.graph.getNode(id))
    .filter((node) => node !== undefined)
    .map(({ id, name, type }) => JSON.stringify({ id, name, type }))
  const about = subjects.length > 0 ? `\n\nThe frames it is about: ${subjects.join(', ')}` : ''
  return `Your task: ${agent.task.trim()}${about}`
}

/** Whether `name` can start now: it is idle, or there is a place for it. */
function hasPlace(store: EditorStore, name: string): boolean {
  const known = findTeamAgent(store, name)
  if (known) return !isChatWorking(known.chat.status)
  return teamOf(store).value.length < maxTeam() || idleTeamAgent(store) !== undefined
}

async function runAgent(
  store: EditorStore,
  agent: AutomaticAgent,
  { frameId, show }: { frameId?: string; show: boolean }
) {
  const reportError = () => void toast.error(agentsMessages.get().failed({ name: agent.name }))
  await until(() => hasPlace(store, agent.name)).toBe(true)
  // It starts afresh, with the rights it has now, even when it worked here before.
  if (findTeamAgent(store, agent.name)) await leaveTeam(store, agent.name)
  const frames = framesOf(store, frameId)

  if (agent.access === 'look') {
    const started = await startReview(store, frames, agent.name, {
      onError: reportError,
      task: agent.task,
      modelId: agent.modelId,
      web: agent.web
    })
    if ('error' in started) reportError()
    else if (show) shownAgent(store).value = agent.name
    return
  }

  const idle = teamOf(store).value.length >= maxTeam() ? idleTeamAgent(store) : undefined
  if (idle) await leaveTeam(store, idle.name)
  const joined = await joinTeam(store, agent.name, {
    onError: reportError,
    role: 'team',
    modelId: agent.modelId,
    web: agent.web,
    instructions: DRAWING_INSTRUCTIONS.trim(),
    // The person let it draw as they set it up, whatever the chat may do now.
    access: 'ask'
  })
  if ('error' in joined) {
    reportError()
    return
  }
  if (show) shownAgent(store).value = agent.name
  void sendShowing(joined.agent.chat, agentTask(store, agent, frames), agent.task).catch(
    () => undefined
  )
}

/**
 * Whether an agent answers in the main chat: a subscription or a coding agent has no other
 * conversation, unless this agent was given a model reached directly.
 */
export function sharesConversation(agent: AutomaticAgent): boolean {
  if (!isACPProvider.value && !isHarnessProvider.value) return false
  return agent.modelId === undefined || resolveTeamModel(agent.modelId) === null
}

/** One agent's task in a request that several share. */
export function namedAgentTask(
  store: EditorStore,
  agent: AutomaticAgent,
  frames: readonly string[] = []
): string {
  const only = agent.access === 'look' ? ' Change nothing: say what you find in your reply.' : ''
  return `As ${agent.name}. ${agentTask(store, agent, frames)}${only}`
}

/** The agents' work as one request, for an agent that has a single conversation. */
export function sharedRequest(
  store: EditorStore,
  agents: readonly AutomaticAgent[],
  frames: readonly string[]
): string {
  const tasks = agents.map(
    (agent, index) => `${index + 1}. ${namedAgentTask(store, agent, frames)}`
  )
  return `${DRAWING_INSTRUCTIONS.trim()}\n\nDo each of these in turn, starting your answer for each with its name:\n\n${tasks.join('\n\n')}`
}

/**
 * Sets agents to work in a document, on the frame that made them start when there is one. Each
 * works beside the main chat in a conversation of its own, and waits for its turn when every
 * place is taken. An agent signed in with a subscription has one conversation only, so the main
 * chat takes the work there. One agent alone comes on screen as it starts. Without an AI provider the chat opens on connecting one.
 */
export function startAutomaticAgents(
  store: EditorStore,
  agents: readonly AutomaticAgent[],
  frameId?: string
): boolean {
  if (agents.length === 0) return false
  const messages = agentsMessages.get()
  if (!isConfigured.value) {
    useLeftPanel().show('ai')
    toast.info(messages.needsProvider)
    return false
  }
  const names = new Intl.ListFormat([navigator.language || 'en']).format(
    agents.map(({ name }) => name)
  )
  const [shared, apart] = partition(agents, sharesConversation)
  if (shared.length > 0) {
    queueChatPrompt(store, sharedRequest(store, shared, framesOf(store, frameId)), {
      displayText: shared.map(({ name, task }) => `${name}: ${task}`).join('\n')
    })
  }
  let line = lines.get(store) ?? Promise.resolve()
  for (const agent of apart) {
    line = line
      .then(() => runAgent(store, agent, { frameId, show: agents.length === 1 }))
      .catch(() => undefined)
  }
  lines.set(store, line)
  useLeftPanel().show('ai')
  toast.info(messages.started({ names }))
  return true
}
