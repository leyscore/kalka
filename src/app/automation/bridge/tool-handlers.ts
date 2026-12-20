import { isPlainObject } from 'es-toolkit'

import type { FigmaAPI } from '@kalka/core/figma-api'
import {
  ALL_TOOLS,
  claimWaitingComments,
  registerComponentCatalog,
  isAtomicTool,
  isToolExposed,
  toolChangesDocument,
  type ToolDef
} from '@kalka/core/tools'
import type { JSONObject } from '@kalka/scene-graph/primitives'
import type { AgentEdit } from '@kalka/vue'

import { claimReplyHTML } from '@/app/ai/acp/reply-html'
import { askInAIPanel } from '@/app/ai/questions/ask'
import {
  agentFinished,
  agentStarted,
  finishSessionWork,
  sessionAgentName,
  setSessionPlan,
  setSessionStatus,
  readAgentSession,
  targetNodeIds,
  touchedNodeIds,
  type AgentActivity,
  type AgentSession
} from '@/app/automation/agents'
import { limitToSelection } from '@/app/automation/bridge/selection-scope'
import type { AutomationTarget } from '@/app/automation/bridge/target'
import {
  AUTOMATION_UNDO_LABEL,
  automationUndoLabel,
  executeAtomicEditorTool,
  runAgentMutation,
  executeWithDocumentUndo
} from '@/app/automation/execution/editor'
import {
  noteAgentLook,
  noteAgentPlan,
  noteAgentStatus,
  noteAgentWrites,
  reviewReminder,
  planReminder,
  statusReminder
} from '@/app/automation/review'
import { noteAgentEdit } from '@/app/document/versions/bursts'
import { useLibraryService } from '@/app/libraries'
import { workedLayers, writtenLayers } from '@/app/presence/activity'
import { agentEditFromChange, holdAgentCreations } from '@/app/presence/edit-effect'

type FigmaFactory = (store: AutomationTarget['store'], pageId?: string) => FigmaAPI

interface ToolResponse {
  result: unknown
  edited: boolean
  /** What the call created and wrote, for showing an agent's edit as it happens. */
  edit?: AgentEdit
  /** What an agent's call read, wrote and builds, for the layers' agent activity. */
  activity?: AgentActivity
}

/** Text a property edit may rewrite: the characters of the text layers its arguments name. */
function textsNamed(store: AutomationTarget['store'], args: unknown): Map<string, string> {
  const texts = new Map<string, string>()
  for (const id of touchedNodeIds(store, args, null)) {
    const node = store.graph.getNode(id)
    if (node?.type === 'TEXT') texts.set(id, node.text)
  }
  return texts
}

function rewrittenTexts(
  store: AutomationTarget['store'],
  before: ReadonlyMap<string, string>
): string[] {
  return [...before].flatMap(([id, characters]) => {
    const node = store.graph.getNode(id)
    return node?.type === 'TEXT' && node.text !== characters ? [id] : []
  })
}

/**
 * The arguments a call runs with. An MCP server that shares only the selection marks its calls,
 * and they stay inside it. A connected agent's write_html may name HTML it wrote in its reply,
 * drawn as it streamed; `streamed` ends that drawing once the layers are written.
 */
function callArguments(
  target: AutomationTarget,
  toolName: string,
  args: unknown
): { toolArgs: Record<string, unknown>; streamed: { done(): void } | null } | { error: string } {
  const requestedArgs = (args as { args?: Record<string, unknown> }).args ?? {}
  const streamed = toolName === 'write_html' ? claimReplyHTML(requestedArgs) : null
  if (streamed && 'error' in streamed) return streamed
  const callArgs = streamed?.args ?? requestedArgs
  const toolArgs =
    (args as { scope?: unknown }).scope === 'selection'
      ? limitToSelection(target.store, toolName, callArgs)
      : callArgs
  return { toolArgs, streamed }
}

export function createAutomationToolHandler(makeFigma: FigmaFactory) {
  return async function handleTool(target: AutomationTarget, args: unknown): Promise<unknown> {
    const toolName = (args as { name?: string }).name
    if (!toolName) throw new Error('Missing "name" in args')
    const call = callArguments(target, toolName, args)
    if ('error' in call) return { ok: true, result: { error: call.error } }
    const { toolArgs, streamed } = call

    // A call from an MCP session shows as that session's agent, working where the call works.
    const session = readAgentSession((args as { agent?: unknown }).agent)
    const reply = session ? agentStarted(target.store, session, target.pageId) : 0
    const response = await runTool(target, toolName, toolArgs, session, streamed)
    let result = response.result
    if (session) {
      const graph = target.store.graph
      noteAgentLook(graph, session.session, toolName, toolArgs, target.pageId)
      noteAgentStatus(session.session, toolName, toolArgs)
      noteAgentPlan(session.session, toolName, toolArgs)
      // People's requests reach the agent in its next result: MCP gives a server no way to call it.
      if (toolName !== 'get_comments' && isPlainObject(result)) {
        const asked = claimWaitingComments(graph)
        if (asked.length > 0)
          result = {
            ...result,
            comments_for_you: {
              note: 'People asked you in comments. Act on each, then answer with reply_to_comment (or ask your question there).',
              threads: asked
            }
          }
      }
      const tool = ALL_TOOLS.find((candidate) => candidate.name === toolName)
      if (tool && toolChangesDocument(tool) && isPlainObject(result)) {
        const written = [...(response.activity?.written ?? []), ...extractNodeIds(response.result)]
        noteAgentWrites(graph, session.session, written)
        const review = reviewReminder(graph, session.session)
        const status = statusReminder(session.session)
        const notes: Record<string, string> = {}
        if (review) notes.review = review
        if (status) notes.status_note = status
        const plan = planReminder(graph, session.session, written)
        if (plan) notes.plan_note = plan
        result = { ...result, ...notes }
      }
      const nodeIds = touchedNodeIds(target.store, toolArgs, response.result)
      agentFinished(target.store, session, {
        reply,
        pageId: target.pageId,
        nodeIds,
        edited: response.edited,
        edit: response.edit,
        activity: response.activity ?? { read: nodeIds, written: [], worked: [] }
      })
    }
    return { ok: true, result }
  }

  /**
   * Runs one tool. A call from an agent shows through its reveal and work marks; other calls
   * flash what they changed.
   */
  async function runTool(
    target: AutomationTarget,
    toolName: string,
    toolArgs: Record<string, unknown>,
    session: AgentSession | null,
    /** The layers were drawn as they streamed: they show at once, with no reveal of their own. */
    streamed: { done(): void } | null = null
  ): Promise<ToolResponse> {
    try {
      return await runToolCall(target, toolName, toolArgs, session, streamed !== null)
    } finally {
      streamed?.done()
    }
  }

  async function runToolCall(
    target: AutomationTarget,
    toolName: string,
    toolArgs: Record<string, unknown>,
    session: AgentSession | null,
    previewed: boolean
  ): Promise<ToolResponse> {
    const store = target.store
    const fromAgent = session !== null
    const def = ALL_TOOLS.find((t) => t.name === toolName && isToolExposed(t, 'mcp'))
    if (!def) throw new Error(`Unknown tool: ${toolName}`)
    const libraryService = useLibraryService()
    libraryService.bindEditor(store)
    registerComponentCatalog(store.graph, libraryService)
    if (def.requiresCanvasKit !== false) await store.loadCanvasKit()
    const figma = makeFigma(store, target.pageId)
    // Set by the host hook, which TypeScript cannot see run.
    const call = { released: false }
    figma.askUser = (questions) =>
      askInAIPanel(
        questions,
        session ? sessionAgentName(store, session) : null,
        session?.session ?? null
      )
    if (session) {
      figma.finishWorking = (ids) => {
        call.released = true
        return finishSessionWork(store, session, ids)
      }
      figma.setAgentStatus = (text) => setSessionStatus(store, session, text)
      figma.setAgentPlan = (sections) => setSessionPlan(store, session, sections)
      figma.commentAuthorName = sessionAgentName(store, session)
    }
    const response = await executeTool(
      target,
      def,
      figma,
      toolArgs,
      figma.commentAuthorName,
      previewed
    )
    if (previewed) response.edit = undefined
    // Letting go of layers is not reading them.
    if (call.released) response.activity = { read: [], written: [], worked: [] }
    // An agent's edit shows through its reveal and its work marks; anyone else's flashes.
    if (def.mutates && !fromAgent) store.flashNodes(extractNodeIds(response.result))
    return response
  }

  async function executeTool(
    target: AutomationTarget,
    def: ToolDef,
    figma: FigmaAPI,
    toolArgs: Record<string, unknown>,
    /** The calling agent's name; undefined for a call that is not an agent's. */
    agentName: string | undefined,
    previewed = false
  ): Promise<ToolResponse> {
    const fromAgent = agentName !== undefined
    const store = target.store
    let result: unknown
    let edit: AgentEdit | undefined
    let activity: AgentActivity | undefined
    if (isAtomicTool(def)) {
      const texts = fromAgent ? textsNamed(store, toolArgs) : new Map<string, string>()
      result = await executeAtomicEditorTool(store, figma, def, toolArgs, {
        label: AUTOMATION_UNDO_LABEL
      })
      edit = { created: [], written: rewrittenTexts(store, texts) }
      const targets = targetNodeIds(store, toolArgs)
      activity = { read: [], written: targets, worked: workedLayers(store.graph, null, targets) }
    } else if (def.mutates) {
      const pageId = writtenPageId(store.graph, toolArgs) ?? figma.currentPageId
      const mutate = () => runAgentMutation(store, pageId, () => def.execute(figma, toolArgs))
      // View tools (selection, viewport, pages) leave the document and its history alone.
      if (toolChangesDocument(def)) {
        // An agent's change keeps the page as it was, so it can be put back from its list.
        if (agentName) noteAgentEdit(store, agentName, pageId)
        // An agent's new layers stay hidden until the edit's reveal plays them in.
        const hold = fromAgent && !previewed ? holdAgentCreations(store) : null
        try {
          result = await executeWithDocumentUndo(
            store,
            pageId,
            automationUndoLabel(def.name),
            mutate,
            (change) => {
              edit = agentEditFromChange(change)
              activity = {
                read: [],
                written: writtenLayers(change),
                worked: workedLayers(store.graph, change, targetNodeIds(store, toolArgs))
              }
            }
          )
        } catch (error) {
          hold?.release()
          throw error
        } finally {
          hold?.stop()
        }
      } else {
        result = await mutate()
        activity = { read: [], written: [], worked: [] }
      }
    } else {
      result = await def.execute(figma, toolArgs)
    }

    if (def.mutates) store.requestRender()
    return { result, edited: def.mutates, edit, activity }
  }
}

/**
 * A parent or a replaced layer on another page puts the new layers there, so that page lays out,
 * loads their fonts, and records the change in its history.
 */
function writtenPageId(
  graph: AutomationTarget['store']['graph'],
  args: Record<string, unknown>
): string | null {
  // As render places it: a replaced layer's parent wins over parent_id.
  const nodeId = args.replace_id ?? args.parent_id
  return typeof nodeId === 'string' ? pageIdOf(graph, nodeId) : null
}

function pageIdOf(graph: AutomationTarget['store']['graph'], nodeId: string): string | null {
  let node = graph.getNode(nodeId)
  while (node && node.type !== 'CANVAS')
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  return node?.id ?? null
}

function extractNodeIds(result: unknown): string[] {
  if (!result || typeof result !== 'object') return []
  const obj = result as JSONObject
  if (typeof obj.deleted === 'string') return []
  const ids: string[] = []
  if (typeof obj.id === 'string') ids.push(obj.id)
  // A script run (`use_figma`) lists the layers it made and changed.
  for (const list of [obj.createdNodeIds, obj.changedNodeIds]) {
    if (Array.isArray(list)) ids.push(...list.filter((id): id is string => typeof id === 'string'))
  }
  if (Array.isArray(obj.results)) {
    for (const item of obj.results) {
      if (item && typeof item === 'object' && typeof (item as JSONObject).id === 'string')
        ids.push((item as JSONObject).id as string)
    }
  }
  return ids
}
