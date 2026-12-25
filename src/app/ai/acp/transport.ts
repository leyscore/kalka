import type {
  ClientSideConnection,
  ContentBlock,
  PromptResponse,
  RequestPermissionRequest,
  SessionNotification,
  SessionUpdate
} from '@agentclientprotocol/sdk'
import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai'
import { compact, debounce, noop } from 'es-toolkit'
import { isValid } from 'js-base64'

import type { ACPAgentDef } from '@kalka/core/constants'

import { AgentExitedError } from '@/app/ai/agents/exited'
import { agentAccess, agentOwnSkills, webAccess } from '@/app/ai/chat/preferences'
import { runMetadata, stampRunTimes, usageTokens } from '@/app/ai/chat/progress/stats'
import { CONNECTED_AGENT_PROMPT } from '@/app/ai/chat/system-prompt'
import type { AgentRights } from '@/app/ai/rights/tools'
import { recordFailure } from '@/app/diagnostics'
import { buildACPMCPServers } from '@/app/integrations/mcp'
import { unlessAborted } from '@/app/runtime/abort'
import type { TauriChild } from '@/app/tauri/process'
import type { UsageCount } from '@/app/usage/ledger'

import {
  formatConnectionError,
  openACPConnection,
  startStep,
  startupError,
  whileRunning
} from './connection'
import { agentLaunch, CODEX_SERVER_NOTE } from './launch'
import { createUpdateMapper } from './map-update'
import { sessionOffer, type AgentChoice } from './offer'
import { otherKalkaServers, ownProgram, refuseOwnProgram } from './own-program'
import { requestPermissionFromUser } from './permission'
import { clearReplyHTML, createReplyHTMLReader, type ReplyHTMLPreview } from './reply-html'
import REPLY_HTML_GUIDE from './reply-html.md?raw'
import { openSession, type RestingSession } from './resume'
import { sessionModeFor, standingAnswer } from './rights'
import { createAgentSettings, type AgentSettings, type AgentSettingsOptions } from './settings'

/** How much of an earlier conversation a new agent session is given, from its end. */
const TRANSCRIPT_MAX_CHARS = 16_000

/**
 * How long an agent stays up with nothing to do. At rest, Claude Code and its adapter hold about
 * 200 MB; it starts again as the person writes, and goes on with the same session.
 */
const REST_AFTER_MS = 15 * 60_000

const IMAGE_DATA_URL = /^data:(image\/[\w.+-]+);base64,(.+)$/

/** What a prompt needs from a session: the connection to the agent and where its updates go. */
export interface ACPPromptSession {
  connection: Pick<ClientSideConnection, 'prompt' | 'cancel' | 'closed'>
  sessionId: string
  onUpdate: ((params: SessionNotification) => void) | null
  /** Aborts when the reply ends, so nothing the agent asked during it stays open. */
  reply?: AbortController
  /** The app is stopping the agent, so its exit ends the reply without a failure. */
  stopping?: boolean
  /** Receives what each reply used, from the agents that say it. */
  onUsage?: (used: ACPReplyUsage) => void
  /** What the session had cost at the last reply, in US dollars: agents give the running total. */
  spent?: number
}

/** What one reply used, as `src/app/usage` counts it. */
export type ACPReplyUsage = Omit<UsageCount, 'provider' | 'model' | 'conversation'>

/** An agent at work in a session of its own, which remembers the conversation. */
interface ACPSession extends ACPPromptSession {
  child: TauriChild
  /** Whether the agent said it reads images in a prompt. */
  readsImages: boolean
  /** The model and effort it works with. */
  settings: AgentSettings
  /** The agent was told how to work and what was said before it joined. */
  briefed: boolean
}

/**
 * Streams one prompt's reply. The stream ends when the agent ends its turn, when the prompt
 * fails, or when the chat stops it; until then the chat stays busy and takes no new message.
 */
export function promptStream(
  session: ACPPromptSession,
  prompt: string | ContentBlock[],
  abortSignal: AbortSignal | undefined,
  describeFailure: (error: unknown) => string,
  /** Draws the HTML blocks of the reply on the canvas as they stream (`./reply-html`). */
  replyHTML?: ReplyHTMLPreview
): ReadableStream<UIMessageChunk> {
  const { connection, sessionId } = session
  const mapper = createUpdateMapper(String(Date.now()))
  const reader = replyHTML ? createReplyHTMLReader(replyHTML) : null

  /** The update as the chat shows it: a reply's HTML blocks go to the canvas instead. */
  function shown(update: SessionUpdate): SessionUpdate | null {
    if (!reader || update.sessionUpdate !== 'agent_message_chunk') return update
    if (update.content.type !== 'text') return update
    const text = reader.read(update.content.text)
    return text ? { ...update, content: { ...update.content, text } } : null
  }

  /** Text the reader still held when the reply ended. A block no call wrote leaves the canvas. */
  function heldBack(): UIMessageChunk[] {
    if (!reader) return []
    const text = reader.close()
    clearReplyHTML()
    if (!text) return []
    return mapper.map({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text }
    })
  }

  function start(controller: ReadableStreamDefaultController<UIMessageChunk>): void {
    let ended = false
    /** The session's cost so far, once the agent gives it. */
    let spent: number | null = null

    function write(chunks: UIMessageChunk[]): void {
      if (!ended) for (const chunk of chunks) controller.enqueue(chunk)
    }

    function end(finish: Omit<Extract<UIMessageChunk, { type: 'finish' }>, 'type'>): void {
      if (ended) return
      write([
        ...heldBack(),
        ...mapper.close(),
        { type: 'finish-step' },
        { type: 'finish', ...finish }
      ])
      ended = true
      session.onUpdate = null
      session.reply?.abort()
      controller.close()
    }

    function count(usage: PromptResponse['usage']): void {
      const before = session.spent ?? 0
      // A total under the last one started again from zero, as after some agents restart.
      const cost = spent === null || spent < before ? spent : spent - before
      session.spent = spent ?? session.spent
      session.onUsage?.({
        replies: 1,
        cost,
        ...(usage && {
          input: Math.max(0, usage.totalTokens - usage.outputTokens),
          output: usage.outputTokens,
          cacheRead: usage.cachedReadTokens ?? 0,
          cacheWrite: usage.cachedWriteTokens ?? 0
        })
      })
    }

    function answered({ stopReason, usage }: PromptResponse): void {
      count(usage)
      end({
        finishReason: stopReason === 'end_turn' ? 'stop' : 'other',
        // Agents that report the turn's usage do so only as it ends.
        ...(usage && { messageMetadata: runMetadata({ tokens: usageTokens(usage) }) })
      })
    }

    function failed(error: unknown): void {
      if (ended) return
      if (session.stopping) {
        end({ finishReason: 'stop' })
        return
      }
      recordFailure('acp.transport.failed', { operation: 'message' }, error)
      const errorText = describeFailure(error)
      if (errorText) write([{ type: 'error', errorText }])
      end({ finishReason: 'error' })
    }

    write([{ type: 'start' }, { type: 'start-step' }])
    // Stopped while the agent was still starting: it is never asked.
    if (abortSignal?.aborted) {
      end({ finishReason: 'stop' })
      return
    }
    session.onUpdate = (params) => {
      if (
        params.update.sessionUpdate === 'usage_update' &&
        params.update.cost?.currency === 'USD'
      ) {
        spent = params.update.cost.amount
      }
      const update = shown(params.update)
      if (update) write(mapper.map(update))
    }
    abortSignal?.addEventListener('abort', () => {
      if (ended) return
      void connection.cancel({ sessionId })
      end({ finishReason: 'stop' })
    })
    const answer = connection.prompt({
      sessionId,
      prompt: typeof prompt === 'string' ? [{ type: 'text', text: prompt }] : prompt
    })
    whileRunning(connection, answer).then(answered).catch(failed)
  }

  return new ReadableStream({ start })
}

function messageText({ parts }: UIMessage): string {
  return parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')
}

/**
 * The conversation before the last user message, as text, for an agent session that starts in
 * a conversation it did not take part in: one reopened from history, or after a restart. Null
 * when there is none. A long one keeps its end, where the work in progress is.
 */
export function earlierConversation(messages: readonly UIMessage[]): string | null {
  const last = messages.findLastIndex(({ role }) => role === 'user')
  const said = messages.slice(0, Math.max(last, 0)).flatMap((message) => {
    const text = message.role === 'system' ? '' : messageText(message).trim()
    return text ? [`${message.role === 'user' ? 'User' : 'Assistant'}: ${text}`] : []
  })
  if (said.length === 0) return null
  const transcript = said.join('\n\n')
  const kept =
    transcript.length > TRANSCRIPT_MAX_CHARS
      ? `[…]\n${transcript.slice(-TRANSCRIPT_MAX_CHARS)}`
      : transcript
  return `Earlier in this conversation, in a session that has ended (the document may have changed since; inspect it before editing):
<conversation>
${kept}
</conversation>`
}

/** A message's images as prompt blocks, from the data URLs the chat stores them as. */
export function imageBlocks(message: UIMessage | undefined): ContentBlock[] {
  return (message?.parts ?? []).flatMap((part) => {
    const [, mimeType, data] = (part.type === 'file' && IMAGE_DATA_URL.exec(part.url)) || []
    return mimeType && data && isValid(data) ? [{ type: 'image' as const, mimeType, data }] : []
  })
}

/** What the person allows now; a reply that is running answers to a change at once. */
function currentRights(): AgentRights {
  return { access: agentAccess.value, web: webAccess.value }
}

async function requestPermission(request: RequestPermissionRequest, reply?: AbortSignal) {
  const optionId = standingAnswer(request, currentRights())
  if (optionId !== null) return { outcome: { outcome: 'selected' as const, optionId } }
  return requestPermissionFromUser(request, reply)
}

/** The token agents reach the canvas with, through the MCP server, started if it was not. */
async function canvasAccess(): Promise<string | null> {
  const [{ getAutomationAuthToken }, { ensureMCPRuntime }] = await Promise.all([
    import('@/app/automation/mcp/spawn'),
    import('@/app/automation/mcp/runtime')
  ])
  await ensureMCPRuntime()
  return getAutomationAuthToken()
}

export interface ACPChatTransportOptions {
  agentDef: ACPAgentDef
  cwd?: string
  /**
   * Receives the agent's own error when a prompt fails. The chat only sees the error chunk's
   * text, so this is how the JSON-RPC code reaches classification and diagnostics.
   */
  onError?: (error: unknown) => void
  onUsage?: ACPPromptSession['onUsage']
  /**
   * Draws the HTML the agent writes in its reply as it streams. With it, the agent is told to
   * write its HTML there and name it in write_html, which is how its pages grow on the canvas.
   */
  replyHTML?: ReplyHTMLPreview
  /** What the document holds as a session starts, so the agent does not spend turns reading it. */
  documentState?: () => string
  /** The model and effort the person chose for this conversation. */
  choice?: () => AgentChoice
  onOffer?: AgentSettingsOptions['onOffer']
  onRefused?: AgentSettingsOptions['onRefused']
}

/** Runs a chat through a coding agent: one process and one session, started before or by its first message. */
export class ACPChatTransport implements ChatTransport<UIMessage> {
  private readonly agentDef: ACPAgentDef
  private readonly cwd: string
  private readonly onError?: (error: unknown) => void
  private readonly onUsage?: ACPPromptSession['onUsage']
  private readonly replyHTML?: ReplyHTMLPreview
  private readonly documentState?: () => string
  private readonly chosen: Pick<AgentSettingsOptions, 'wanted' | 'onOffer' | 'onRefused'>
  private session: ACPSession | null = null
  /** The session on its way up, whether a message waits for it or not. */
  private starting: Promise<ACPSession> | null = null
  /** The agent's process, from the moment it runs. */
  private child: TauriChild | null = null
  private destroying = false
  /** The session of an agent stopped while it had nothing to do, for the next one to go on with. */
  private resting: RestingSession | null = null
  /** Whether the agent was stopped at rest and has not started since. */
  private asleep = false
  /** Counts the quiet time again from now. */
  private readonly restLater = debounce(() => this.rest(), REST_AFTER_MS)

  constructor(options: ACPChatTransportOptions) {
    const { agentDef, cwd = '.', onError, onUsage, replyHTML, documentState } = options
    const { choice = () => ({}), onOffer, onRefused } = options
    this.chosen = { wanted: choice, onOffer, onRefused }
    this.agentDef = agentDef
    this.cwd = cwd
    this.onError = onError
    this.onUsage = onUsage
    this.replyHTML = replyHTML
    this.documentState = documentState
  }

  async sendMessages({
    messages,
    abortSignal
  }: Parameters<ChatTransport<UIMessage>['sendMessages']>[0]): Promise<
    ReadableStream<UIMessageChunk>
  > {
    const session = this.session ?? (await unlessAborted(this.firstSession(), abortSignal))
    this.restLater()
    if (!abortSignal?.aborted) {
      const ready = whileRunning(session.connection, session.settings.apply())
      await unlessAborted(ready, abortSignal)
    }
    const request = messages.findLast(({ role }) => role === 'user')
    const text = request ? messageText(request) : ''
    // A new session hears the conversation so far, so a reopened one continues where it was.
    const prompt: ContentBlock[] = [
      { type: 'text', text: session.briefed ? text : this.briefing(messages, text) },
      // An agent that reads images gets them as they are; one that does not still gets the text.
      ...(session.readsImages ? imageBlocks(request) : [])
    ]
    // A message stopped before the agent was asked leaves it still to be told.
    session.briefed ||= !abortSignal?.aborted
    session.reply = new AbortController()
    session.reply.signal.addEventListener('abort', () => this.restLater(), { once: true })
    return stampRunTimes(
      promptStream(
        session,
        prompt,
        abortSignal,
        (error) => {
          // The next message starts another agent.
          if (error instanceof AgentExitedError && this.session === session) this.session = null
          this.onError?.(error)
          return formatConnectionError(error, this.agentDef)
        },
        this.replyHTML
      )
    )
  }

  /** The first message of a session: how to work here, what the document holds, and the talk so far. */
  private briefing(messages: readonly UIMessage[], text: string): string {
    return compact([
      CONNECTED_AGENT_PROMPT,
      this.agentDef.id === 'codex' && CODEX_SERVER_NOTE,
      this.replyHTML && REPLY_HTML_GUIDE,
      this.documentState && `# The document now\n\n${this.documentState()}`,
      earlierConversation(messages),
      text
    ]).join('\n\n')
  }

  /**
   * Starts the agent and its session now, while the person writes: starting Claude Code and
   * connecting its servers takes about half a minute before the model sees a prompt.
   */
  warm(): void {
    if (this.session || this.destroying) return
    // The first message tries again, and its error reaches the chat.
    this.start().catch(noop)
  }

  /**
   * The person chose another model or effort. The agent changes at once, so what the new model
   * offers shows; one that is replying changes before the next message, and one at rest starts.
   */
  choiceChanged(): void {
    this.wake()
    if (this.session && !this.session.onUpdate) void this.session.settings.apply()
  }

  /** Starts an agent that was stopped at rest, as the person writes again. */
  wake(): void {
    if (this.asleep) this.warm()
  }

  /** Stops an agent that has had nothing to do for a while, and keeps its session for later. */
  private rest(): void {
    const { session } = this
    if (!session || session.onUpdate) return
    session.stopping = true
    this.session = null
    this.child = null
    this.asleep = true
    // One that was never asked anything has nothing to go back to.
    if (session.briefed) this.resting = { sessionId: session.sessionId, spent: session.spent }
    session.child.kill().catch(noop)
  }

  async reconnectToStream(): Promise<null> {
    return null
  }

  /** Stops the agent at once, also one that is still starting. */
  async destroy(): Promise<void> {
    this.destroying = true
    this.restLater.cancel()
    if (this.session) this.session.stopping = true
    this.session = null
    await this.child?.kill()
  }

  /** The session the first message takes: the one started ahead, or another when that failed. */
  private firstSession(): Promise<ACPSession> {
    return this.starting ? this.starting.catch(() => this.start()) : this.start()
  }

  private start(): Promise<ACPSession> {
    this.asleep = false
    this.starting ??= this.startWithLatest()
      .then((session) => {
        this.session = session
        this.restLater()
        return session
      })
      .finally(() => {
        this.starting = null
      })
    return this.starting
  }

  /** Starts on the person's own agent when it is newer than the adapter's copy, else on that. */
  private async startWithLatest(): Promise<ACPSession> {
    const own = await ownProgram(this.agentDef.id)
    if (Object.keys(own).length === 0) return this.startSession()
    return this.startSession(own).catch((error: unknown) => {
      if (this.destroying) throw error
      refuseOwnProgram(this.agentDef.id)
      return this.startSession()
    })
  }

  private async startSession(program: Record<string, string> = {}): Promise<ACPSession> {
    const { agentDef, cwd } = this
    const authorizationToken = await canvasAccess().catch((error: unknown) => {
      throw startupError(error, agentDef)
    })
    const rights = currentRights()
    const servers = await buildACPMCPServers({
      authorizationToken,
      readOnly: rights.access === 'read'
    })
    const { env, mcpServers, meta } = agentLaunch(agentDef.id, servers, rights, {
      ownSkills: agentOwnSkills.value,
      otherKalka: await otherKalkaServers(agentDef.id)
    })
    let session: ACPSession | null = null
    const stopping = () => this.destroying || session?.stopping === true
    const { connection, child, initialized } = await openACPConnection({
      agentDef,
      env: { ...env, ...program },
      client: {
        requestPermission: (request) => requestPermission(request, session?.reply?.signal),
        async sessionUpdate(params) {
          const { update } = params
          if (update.sessionUpdate === 'config_option_update') {
            session?.settings.update(sessionOffer(update))
          }
          session?.onUpdate?.(params)
        }
      },
      destroying: stopping,
      onSpawn: (child) => {
        this.child = child
      },
      // The next message starts another one.
      onUnexpectedClose: () => {
        this.session = null
        this.child = null
      }
    })
    const starting = { agentDef, child, destroying: stopping }
    // Tried once: an agent that fails on it starts anew the next time, with the talk as text.
    const { resting } = this
    this.resting = null
    const opened = await startStep(starting, () =>
      openSession({
        connection,
        capabilities: initialized.agentCapabilities,
        request: { cwd, mcpServers, ...(meta && { _meta: meta }) },
        resting
      })
    )
    const { sessionId, modes, models, configOptions, resumed } = opened
    const modeId = sessionModeFor(agentDef.id, rights.access, modes?.availableModes ?? [])
    if (modeId && modeId !== modes?.currentModeId) {
      await startStep(starting, () =>
        whileRunning(connection, connection.setSessionMode({ sessionId, modeId }))
      )
    }
    const settings = createAgentSettings({
      ...this.chosen,
      connection,
      sessionId,
      offer: sessionOffer({ configOptions, models })
    })
    await startStep(starting, () => whileRunning(connection, settings.apply()))
    session = {
      connection,
      sessionId,
      child,
      onUpdate: null,
      onUsage: this.onUsage,
      settings,
      readsImages: initialized.agentCapabilities?.promptCapabilities?.image === true,
      briefed: resumed,
      ...(resumed && { spent: resting?.spent })
    }
    return session
  }
}
