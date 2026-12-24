import type { Chat } from '@ai-sdk/vue'
import type { UIMessage } from 'ai'
import { shallowRef, type ShallowRef } from 'vue'

import { classifyAIChatError, type AIChatFailure } from '@/app/ai/chat/failure'
import { agentsAtOnce } from '@/app/ai/chat/preferences'
import type { AgentToolset } from '@/app/ai/chat/tool-loop'
import type { DirectAIModelRuntime } from '@/app/ai/models/runtime'
import type { AIModelRole } from '@/app/ai/models/types'
import { BUILT_IN_AGENT_MENTION } from '@/app/comments/service'
import type { EditorStore } from '@/app/editor/active-store'
import type { AgentAccess, WebAccess } from '@/app/settings/preferences/choices'

/** Agents that work in one document at once, the main chat's included, as the person chose. */
export const maxAgents = () => agentsAtOnce.value

/**
 * Named agents beside the main chat. One that has finished stays, idle, and takes the next task
 * rather than a new agent joining.
 */
export const maxTeam = () => maxAgents() - 1

/** The first named agent that is not working, to hand a new task to. */
export function idleTeamAgent(store: EditorStore): TeamAgent | undefined {
  return teamOf(store).value.find((agent) => !isChatWorking(agent.chat.status))
}

/** Whether a chat is sending or receiving a reply. */
export function isChatWorking(status: string): boolean {
  return status === 'submitted' || status === 'streaming'
}

/** How many of the document's named agents are working now. */
export function workingTeamAgents(store: EditorStore): number {
  return teamOf(store).value.filter((agent) => isChatWorking(agent.chat.status)).length
}

/** An agent the person named with @Name, working beside the main chat in its own conversation. */
export interface TeamAgent {
  name: string
  chat: Chat<UIMessage>
  /** Why its last reply failed; null once it is asked again. */
  failure: Readonly<ShallowRef<AIChatFailure | null>>
}

const teams = new WeakMap<EditorStore, ShallowRef<readonly TeamAgent[]>>()

/** The named agents of a document, in the order they joined. */
export function teamOf(store: EditorStore): ShallowRef<readonly TeamAgent[]> {
  let team = teams.get(store)
  if (!team) {
    team = shallowRef([])
    teams.set(store, team)
  }
  return team
}

const shownAgents = new WeakMap<EditorStore, ShallowRef<string | null>>()

/**
 * Whose conversation a document's chat shows: a named agent's, or the main chat's when null. The
 * chat's tabs and the agents' faces over the full-screen canvas choose it.
 */
export function shownAgent(store: EditorStore): ShallowRef<string | null> {
  let shown = shownAgents.get(store)
  if (!shown) {
    shown = shallowRef<string | null>(null)
    shownAgents.set(store, shown)
  }
  return shown
}

/** A name such as Fern or Orbit-2: a letter, then letters, digits, `-` or `_`. */
const MENTION = /^@(\p{L}[\p{L}\p{N}_-]{0,23})(?=\s|$)/u

/** The agent a message starts by addressing, as in "@Fern build the pricing section". */
export function leadingMention(text: string): string | null {
  return MENTION.exec(text.trimStart())?.[1] ?? null
}

/** Which named agent `name` is, ignoring case; the main chat's names are not named agents. */
export function findTeamAgent(store: EditorStore, name: string): TeamAgent | undefined {
  const wanted = name.toLowerCase()
  return teamOf(store).value.find((agent) => agent.name.toLowerCase() === wanted)
}

/** Whether `name` reaches the main chat: @agent, or the callsign it answers under. */
export function namesLeadAgent(name: string, leadName: string | undefined): boolean {
  const lower = name.toLowerCase()
  return lower === BUILT_IN_AGENT_MENTION.toLowerCase() || lower === leadName?.toLowerCase()
}

/** The system prompt of a named agent: who it is, and how it shares the document. */
export function teamInstructions(systemPrompt: string, name: string): string {
  return [
    systemPrompt,
    `## Working beside other agents\n\nYou are ${name}. Other agents may work in this document at the same time, each on frames of its own. Build what you were asked in frames you create or were pointed at. When a tool answers that another agent is building a frame, leave that frame alone: do your other steps first, then try once more, and if it is still taken, say so in your reply and name the agent, so the person can hand the work over.`
  ].join('\n\n')
}

export type JoinTeamResult = { agent: TeamAgent } | { error: 'full' } | { error: 'unsupported' }

/** The model a named agent talks to: its own, else the role's, else the Design model. */
async function teamRuntime(
  role: AIModelRole,
  modelId: string | undefined
): Promise<DirectAIModelRuntime | null> {
  const { createAIModelRuntime, createProfileRuntime } = await import('@/app/ai/models')
  const tries = [
    () => (modelId === undefined ? null : createProfileRuntime(modelId)),
    () => createAIModelRuntime(role)
  ]
  for (const read of tries) {
    const runtime = await Promise.resolve(read()).catch(() => null)
    if (runtime?.kind === 'direct' && runtime.role.profile.capabilities.includes('tools'))
      return runtime
  }
  const design = await createAIModelRuntime('design')
  return design?.kind === 'direct' ? design : null
}

/**
 * Add a named agent to the document, or return the one already there. It talks to the Design
 * model the person set up, through a direct connection, in a conversation kept in memory.
 */
export async function joinTeam(
  store: EditorStore,
  name: string,
  {
    onError,
    role = 'design',
    instructions,
    toolset,
    access,
    web,
    modelId
  }: {
    onError: (error: unknown) => void
    /**
     * The model it talks to: the Design model, or another role's, such as Review, when the
     * person assigned one; a role reached otherwise falls back to the Design model.
     */
    role?: AIModelRole
    /** Its job, added to the instructions every named agent has. */
    instructions?: string
    /** What it may call, when its job is narrower than designing. */
    toolset?: AgentToolset
    /** Its own rights, for an agent the person set up apart from the chat's. */
    access?: AgentAccess
    /** Whether it goes online, when that was chosen for it. */
    web?: WebAccess
    /** A model of its own, before the role's; one that is gone or cannot draw is passed over. */
    modelId?: string
  }
): Promise<JoinTeamResult> {
  const existing = findTeamAgent(store, name)
  if (existing) return { agent: existing }
  const team = teamOf(store)
  if (team.value.length >= maxTeam()) return { error: 'full' }

  const [{ Chat }, runtime, toolLoop, { settleReply }, { default: systemPrompt }] =
    await Promise.all([
      import('@ai-sdk/vue'),
      teamRuntime(role, modelId),
      import('@/app/ai/chat/tool-loop'),
      import('@/app/ai/chat/ended'),
      import('@/app/ai/chat/system-prompt')
    ])
  if (!runtime) return { error: 'unsupported' }
  // Another call may have added the same agent while the model loaded.
  const raced = findTeamAgent(store, name)
  if (raced) return { agent: raced }
  if (team.value.length >= maxTeam()) return { error: 'full' }

  // The transport says why a reply failed, then the chat only that it did: the first one tells.
  const failure = shallowRef<AIChatFailure | null>(null)
  const report = (error: unknown) => {
    if (failure.value) return
    failure.value = classifyAIChatError(error)
    onError(error)
  }
  const transport = toolLoop.createToolLoopTransport({
    store,
    ...toolLoop.directModelOptions(runtime),
    onError: report,
    lane: name,
    instructions: [teamInstructions(systemPrompt, name), instructions]
      .filter((part) => part !== undefined)
      .join('\n\n'),
    toolset,
    access,
    web
  })
  const chat: Chat<UIMessage> = new Chat<UIMessage>({
    transport: {
      reconnectToStream: (options) => transport.reconnectToStream(options),
      sendMessages(options) {
        failure.value = null
        return transport.sendMessages(options)
      }
    },
    onError: report,
    onFinish: (end) => void settleReply(chat, store, end, { name, lane: name })
  })
  const agent: TeamAgent = { name, chat, failure }
  team.value = [...team.value, agent]
  return { agent }
}

/** The named agent stops and leaves the document, its canvas cursor and its marks with it. */
export async function leaveTeam(store: EditorStore, name: string): Promise<void> {
  const agent = findTeamAgent(store, name)
  if (!agent) return
  const team = teamOf(store)
  team.value = team.value.filter((entry) => entry !== agent)
  await agent.chat.stop()
  const { dropLane } = await import('@/app/ai/tools')
  dropLane(store, agent.name)
}
