import { castArray } from 'es-toolkit/compat'
import { isString } from 'es-toolkit/predicate'
import * as v from 'valibot'

import type { PlannedSection } from '@kalka/core/figma-api'
import type { AgentEdit } from '@kalka/vue'

import { dropSessionQuestions } from '@/app/ai/questions/queue'
import { isUnknownRecord, type UnknownRecord } from '@/app/automation/bridge/target'
import type { EditorStore } from '@/app/editor/active-store'
import {
  finishWorking,
  keepWorking,
  markWorking,
  recordLayerActivity
} from '@/app/presence/activity'
import { showAgentEdit, stopAgentReveals } from '@/app/presence/edit-effect'
import { agentWorkEnded, agentWorkResumed } from '@/app/presence/finished'
import { addAgent, agentPlacement, presenceOf, type AgentHandle } from '@/app/presence/registry'
import { MAX_NAME_LENGTH } from '@/app/presence/schema'

/** Silence after which an MCP agent is no longer drawn on the canvas. */
export const MCP_AGENT_IDLE_MS = 20_000
/**
 * An agent that said what it builds writes its next section between two calls, which takes far
 * longer than reading does: it stays at work this long, so its loading never blinks out mid-page.
 */
export const MCP_AGENT_BUILDING_MS = 3 * 60_000
/**
 * An MCP client does not say when its reply ends, and its agent can think or write for minutes
 * between two calls. Its work counts as finished after this long, or as soon as it rests when it
 * let go of all it built.
 */
export const MCP_AGENT_DONE_MS = 3 * 60_000
/** Clients can crash without closing their session, so silent ones are forgotten in the end. */
export const MCP_AGENT_GONE_MS = 10 * 60_000

const clientName = v.pipe(v.string(), v.trim(), v.maxLength(MAX_NAME_LENGTH))
const agentSession = v.object({
  kind: v.picklist(['mcp', 'acp', 'harness']),
  session: v.pipe(v.string(), v.minLength(1), v.maxLength(128)),
  // A name that does not fit is left out rather than losing the call.
  client: v.fallback(v.optional(clientName), undefined)
})

/** Who made a tool call: a session of an MCP client, or one of the app's own chats. */
export type AgentSession = v.InferOutput<typeof agentSession>

/** The session the MCP server says a call came from; null when it names none. */
export function readAgentSession(value: unknown): AgentSession | null {
  const { success, output } = v.safeParse(agentSession, value)
  return success ? output : null
}

type Timer = ReturnType<typeof setTimeout>

/** A session's agent in one document: its presence there, and when it rests and leaves. */
class SessionAgent {
  readonly kind: AgentSession['kind']
  readonly handle: AgentHandle
  /** How many of its chat's replies ended; a call of an earlier one no longer shows. */
  replies = 0
  /** It said it is done with all it built, and edited nothing since. */
  private saidDone = false
  private resting?: Timer
  private ending?: Timer
  private leaving?: Timer

  constructor(
    private readonly store: EditorStore,
    private readonly session: AgentSession
  ) {
    this.kind = session.kind
    this.handle = addAgent(store, session.kind, session.client || undefined)
  }

  /** Something it did: it stays for a while from now on. */
  stay(): void {
    this.dropTimers()
    this.leaving = setTimeout(() => leave(this.session.session, this.store), MCP_AGENT_GONE_MS)
    // The app's own chats say when a reply ends, so their agents never rest in the middle of one.
    if (this.kind !== 'mcp') return
    const { agents } = presenceOf(this.store)
    const isBuilding =
      !this.saidDone && !!agents.value.find(({ id }) => id === this.handle.id)?.note
    const patience = isBuilding ? MCP_AGENT_BUILDING_MS : MCP_AGENT_IDLE_MS
    this.resting = setTimeout(() => {
      this.rest()
      if (this.saidDone) this.end()
    }, patience)
    this.ending = setTimeout(() => this.end(), MCP_AGENT_DONE_MS)
  }

  /** It edits: whatever it seemed to have finished, it is still at work. */
  edits(): void {
    this.saidDone = false
    if (this.kind === 'mcp') agentWorkResumed(this.store, this.handle)
  }

  /** It let go of what it built. */
  letGo(): void {
    const { agents } = presenceOf(this.store)
    this.saidDone = !agents.value.find(({ id }) => id === this.handle.id)?.working?.length
  }

  /** Its work is over. */
  end(): void {
    agentWorkEnded(this.store, this.handle)
  }

  /** Off the canvas, still among the document's agents. */
  rest(): void {
    clearTimeout(this.resting)
    stopAgentReveals(this.handle)
    const nothing = { note: undefined, plan: undefined, cursor: undefined, selection: undefined }
    this.handle.update({ status: 'idle', ...nothing })
  }

  remove(): void {
    this.dropTimers()
    this.end()
    stopAgentReveals(this.handle)
    this.handle.remove()
  }

  private dropTimers(): void {
    clearTimeout(this.resting)
    clearTimeout(this.ending)
    clearTimeout(this.leaving)
  }
}

/** The agents of each session, by the document they work in: every call names its own. */
const sessions = new Map<string, Map<EditorStore, SessionAgent>>()

const existingAgent = (store: EditorStore, { session }: AgentSession) =>
  sessions.get(session)?.get(store)

/** The agent of a session in a document, which arrives there with its first call. */
function agentOf(store: EditorStore, session: AgentSession): SessionAgent {
  const known = existingAgent(store, session)
  if (known) return known
  const arrived = new SessionAgent(store, session)
  const documents = sessions.get(session.session) ?? new Map<EditorStore, SessionAgent>()
  sessions.set(session.session, documents.set(store, arrived))
  return arrived
}

function leave(sessionId: string, store: EditorStore): void {
  const documents = sessions.get(sessionId)
  documents?.get(store)?.remove()
  documents?.delete(store)
  if (documents?.size === 0) sessions.delete(sessionId)
}

/** The arguments of an editing tool that name what it changes. */
const TARGETS = ['id', 'ids', 'node_id', 'node_ids', 'target_id']
/** The arguments and results of any tool that name layers, those it only writes into included. */
const LAYERS = [...TARGETS, 'parent_id', 'root_id']
/** The lists of layers in a tool's result. */
const LAYER_LISTS = ['results', 'selection', 'nodes']

const entriesOf = (record: UnknownRecord, fields: readonly string[]) =>
  fields.flatMap((field) => castArray(record[field]))

/** The layers `value`, a call's arguments or result, names in its own fields and in its lists. */
function layersIn(value: unknown): string[] {
  if (!isUnknownRecord(value)) return []
  const listed = entriesOf(value, LAYER_LISTS).map((item) => isUnknownRecord(item) && item.id)
  return [...entriesOf(value, LAYERS), ...listed].filter(isString)
}

/** `ids` once each, without pages and the document: those are where an agent is, not its work. */
const onlyLayers = ({ graph }: EditorStore, ids: string[]) =>
  [...new Set(ids)].filter((id) => {
    const type = graph.getNode(id)?.type
    return type !== undefined && type !== 'CANVAS' && id !== graph.rootId
  })

/**
 * Layers from the arguments first, then those from the answer. The order decides which one the
 * agent points at.
 */
export const touchedNodeIds = (store: EditorStore, args: unknown, result: unknown): string[] =>
  onlyLayers(store, [...layersIn(args), ...layersIn(result)])

/** The layers an editing call's arguments say it changes, not the parent it writes into. */
export const targetNodeIds = (store: EditorStore, args: unknown): string[] =>
  onlyLayers(store, isUnknownRecord(args) ? entriesOf(args, TARGETS).filter(isString) : [])

/** What one agent call read, what it wrote, and the layers it builds from then on. */
export interface AgentActivity {
  read: readonly string[]
  written: readonly string[]
  worked: readonly string[]
}

/**
 * A session started a tool call on `pageId`: its agent shows it is at work there. Returns the
 * reply the call belongs to, for `agentFinished`.
 */
export function agentStarted(store: EditorStore, session: AgentSession, pageId: string): number {
  const agent = agentOf(store, session)
  agent.handle.update({ status: 'thinking', pageId })
  agent.stay()
  return agent.replies
}

/** A finished tool call, as its agent shows it. */
interface FinishedCall {
  /** What `agentStarted` gave. */
  reply: number
  pageId: string
  nodeIds: readonly string[]
  edited: boolean
  edit?: AgentEdit
  activity?: AgentActivity
  /** It completed the screen, so the agent is done with all it built. */
  done?: boolean
}

/**
 * Puts the agent's cursor on what the call read or wrote, and marks it as editing when it wrote.
 */
export function agentFinished(store: EditorStore, session: AgentSession, call: FinishedCall): void {
  const agent = agentOf(store, session)
  // A call that was running when its chat's reply ended lands without bringing the agent back
  // or moving it away from what a later reply works on.
  if (call.reply !== agent.replies) return
  const { handle } = agent
  const { pageId, activity } = call
  const status = call.edited ? 'editing' : 'thinking'
  if (call.edited) agent.edits()
  handle.update({ status, pageId, ...agentPlacement(store, call.nodeIds, pageId) })
  if (activity) {
    recordLayerActivity(store, handle, 'read', activity.read)
    recordLayerActivity(store, handle, 'write', activity.written)
    markWorking(store, handle, activity.worked)
  }
  keepWorking(store, handle)
  // An edit loads on the canvas, after the agent's edits still loading.
  if (call.edit) showAgentEdit(store, call.edit, { agent: handle })
  // The layers it just wrote were marked above; a finished screen lets go of them all.
  if (call.done) {
    finishWorking(store, handle, null)
    agent.letGo()
  }
  agent.stay()
}

/** The name a session's agent goes by in this document, which its comment replies carry. */
export const sessionAgentName = (store: EditorStore, session: AgentSession): string =>
  agentOf(store, session).handle.name

/** A session's agent says what it is doing now, shown by its name; an empty text clears it. */
export function setSessionStatus(store: EditorStore, session: AgentSession, text: string): void {
  existingAgent(store, session)?.handle.update({ note: text || undefined })
}

/** A session's agent announces the sections it will build; an empty list clears them. */
export function setSessionPlan(
  store: EditorStore,
  session: AgentSession,
  sections: readonly PlannedSection[]
): void {
  const plan = sections.length > 0 ? [...sections] : undefined
  existingAgent(store, session)?.handle.update({ plan })
}

/**
 * A session's agent says it is done with `nodeIds`, or with all it builds in this document, as
 * `finish_working_on_nodes` does. Returns the layers it let go of.
 */
export function finishSessionWork(
  store: EditorStore,
  session: AgentSession,
  nodeIds: readonly string[] | null
): string[] {
  const agent = existingAgent(store, session)
  if (!agent) return []
  const released = finishWorking(store, agent.handle, nodeIds)
  agent.letGo()
  return released
}

/**
 * The app's own ACP or Pi chat ended a reply, finished, stopped, or failed: that chat's agents
 * rest now rather than when their idle timer runs out, and what they still ask leaves the screen:
 * nobody reads the answers of a reply that is over. Only the app's chats send these kinds
 * (`src/app/integrations/mcp`), so no outside MCP client is touched.
 */
export function restAgents(kind: Exclude<AgentSession['kind'], 'mcp'>): void {
  const everywhere = [...sessions].flatMap(([sessionId, documents]) =>
    [...documents].map(([store, agent]) => ({ sessionId, store, agent }))
  )
  for (const { sessionId, store, agent } of everywhere) {
    if (agent.kind !== kind) continue
    dropSessionQuestions(sessionId)
    agent.replies++
    agent.rest()
    finishWorking(store, agent.handle)
    agent.end()
  }
}

/** Removes the session's agents and its open questions from every tab. */
export function endAgentSession(sessionId: string): void {
  dropSessionQuestions(sessionId)
  const documents = [...(sessions.get(sessionId)?.keys() ?? [])]
  for (const store of documents) leave(sessionId, store)
}
