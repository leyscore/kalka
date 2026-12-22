import { isPlainObject } from 'es-toolkit'

import { ALL_TOOLS, claimWaitingComments, toolChangesDocument } from '@kalka/core/tools'

import { claimReplyHTML } from '@/app/ai/acp/reply-html'
import {
  agentFinished,
  agentStarted,
  readAgentSession,
  touchedNodeIds,
  type AgentSession
} from '@/app/automation/agents'
import type { FigmaFactory } from '@/app/automation/bridge/figma-factory'
import { limitToSelection } from '@/app/automation/bridge/selection-scope'
import type { AutomationTarget, UnknownRecord } from '@/app/automation/bridge/target'
import {
  resultNodeIds,
  runTool,
  type ToolCall,
  type ToolOutcome
} from '@/app/automation/bridge/tool-run'
import { noteAgentLook, noteAgentWrites, reviewReminder } from '@/app/automation/review'

/** A tool call as the MCP server and the CLI send it. */
interface ToolRequest {
  name?: string
  args?: UnknownRecord
  /** The session of the agent that calls, when one does. */
  agent?: unknown
  /** Set by a server that shares only the selection, which its calls then may not leave. */
  scope?: unknown
}

const COMMENTS_NOTE =
  'People asked you in comments. Act on each, then answer with reply_to_comment (or ask your question there).'

/** Runs tools by name on a document; an agent's calls show it at work there. */
export const createAutomationToolHandler =
  (makeFigma: FigmaFactory) =>
  async (target: AutomationTarget, request: unknown): Promise<unknown> => {
    const { name, args: asked = {}, agent, scope } = request as ToolRequest
    if (!name) throw new Error('Missing "name" in args')
    // A connected agent's write_html may name HTML of its reply, drawn as it streamed.
    const streamed = name === 'write_html' ? claimReplyHTML(asked) : null
    if (streamed && 'error' in streamed) return streamed
    const given = streamed?.args ?? asked
    const args = scope === 'selection' ? limitToSelection(target.store, name, given) : given
    const session = readAgentSession(agent)
    const call: ToolCall = { target, name, args, session, drawn: streamed !== null }
    // The drawing gives way to the layers once they are written, or to nothing if that failed.
    const run = () => runTool(makeFigma, call).finally(() => streamed?.done())
    if (!session) {
      const { screen, result } = await run()
      return screen?.result ?? result
    }

    const { store, pageId } = target
    const reply = agentStarted(store, session, pageId)
    const outcome = await run()
    const result = withNotes(call, session, outcome)
    const nodeIds = touchedNodeIds(store, args, outcome.result)
    const activity = outcome.activity ?? { read: nodeIds, written: [], worked: [] }
    agentFinished(store, session, {
      ...outcome,
      reply,
      pageId,
      nodeIds,
      activity,
      done: outcome.screen !== undefined
    })
    return result
  }

/**
 * An agent's result with what the app has to tell it: people's comments, and what it has yet to
 * look at or say. MCP gives a server no way to call an agent, so these wait for its next result.
 */
function withNotes({ target, name, args }: ToolCall, agent: AgentSession, outcome: ToolOutcome) {
  const { graph } = target.store
  const { session } = agent
  noteAgentLook(graph, session, name, args, target.pageId)

  const { screen } = outcome
  const result = screen?.result ?? outcome.result
  if (!isPlainObject(result)) return result
  const threads = name === 'get_comments' ? [] : claimWaitingComments(graph)
  const comments = threads.length > 0 && { comments_for_you: { note: COMMENTS_NOTE, threads } }
  const def = ALL_TOOLS.find((tool) => tool.name === name)
  if (!def || !toolChangesDocument(def)) return { ...result, ...comments }

  const written = [...(outcome.activity?.written ?? []), ...resultNodeIds(outcome.result)]
  noteAgentWrites(graph, session, written)
  if (screen?.pictured)
    noteAgentLook(graph, session, 'get_screenshot', { id: screen.id }, target.pageId)
  const review = reviewReminder(graph, session)
  return { ...result, ...comments, ...(review && { review }) }
}
