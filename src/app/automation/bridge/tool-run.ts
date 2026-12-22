import { isString } from 'es-toolkit/predicate'

import type { FigmaAPI } from '@kalka/core/figma-api'
import {
  ALL_TOOLS,
  finishesScreen,
  isAtomicTool,
  isToolExposed,
  registerComponentCatalog,
  showFinishedScreen,
  toolChangesDocument,
  type FinishedScreen,
  type ToolDef
} from '@kalka/core/tools'
import type { AgentEdit } from '@kalka/vue'

import { agentAccess, webAccess } from '@/app/ai/chat/preferences'
import { askInAIPanel } from '@/app/ai/questions/ask'
import { toolRefusal } from '@/app/ai/rights/tools'
import {
  finishSessionWork,
  sessionAgentName,
  setSessionPlan,
  setSessionStatus,
  targetNodeIds,
  touchedNodeIds,
  type AgentActivity,
  type AgentSession
} from '@/app/automation/agents'
import type { FigmaFactory } from '@/app/automation/bridge/figma-factory'
import {
  isUnknownRecord,
  type AutomationTarget,
  type UnknownRecord
} from '@/app/automation/bridge/target'
import {
  AUTOMATION_UNDO_LABEL,
  automationUndoLabel,
  executeAtomicEditorTool,
  executeWithDocumentUndo,
  runAgentMutation
} from '@/app/automation/execution/editor'
import { noteAgentEdit } from '@/app/document/versions/bursts'
import type { EditorStore } from '@/app/editor/active-store'
import { useLibraryService } from '@/app/libraries'
import { workedLayers, writtenLayers } from '@/app/presence/activity'
import { agentEditFromChange, holdAgentCreations } from '@/app/presence/edit-effect'

/** One call of a tool on a document. */
export interface ToolCall {
  target: AutomationTarget
  name: string
  args: UnknownRecord
  /** The agent that calls; null for the CLI and other callers that show no agent. */
  session: AgentSession | null
  /** The layers were drawn as the agent wrote them, so they show at once, with no reveal. */
  drawn?: boolean
}

/** What a call returned, and what shows of it on the canvas. */
export interface ToolOutcome {
  result: unknown
  /** Whether the tool is one that edits, even when this call changed nothing. */
  edited: boolean
  /** The layers it made and the texts it rewrote, which play in as an agent's edit. */
  edit?: AgentEdit
  /** What it read, wrote and builds from then on, marked on the layers. */
  activity?: AgentActivity
  /** The screen a finished write completed, as the person now sees it. */
  screen?: FinishedScreen | null
}

const NO_ACTIVITY: AgentActivity = { read: [], written: [], worked: [] }

/** The layers a result says a tool made or changed; a deletion's are gone. */
export function resultNodeIds(result: unknown): string[] {
  if (!isUnknownRecord(result) || typeof result.deleted === 'string') return []
  // `createdNodeIds` and `changedNodeIds` are how a script run lists its own.
  const { id, createdNodeIds, changedNodeIds, results } = result
  const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
  const listed = listOf(results).map((item) => isUnknownRecord(item) && item.id)
  return [id, ...listOf(createdNodeIds), ...listOf(changedNodeIds), ...listed].filter(isString)
}

/** The text layers among those `args` name, by what they say now. */
const textsNamed = (store: EditorStore, args: UnknownRecord) =>
  new Map(
    touchedNodeIds(store, args, null).flatMap((id) => {
      const layer = store.graph.getNode(id)
      return layer?.type === 'TEXT' ? [[id, layer.text] as const] : []
    })
  )

/**
 * The page a call writes to. A parent or a replaced layer may be on another page than the call's,
 * which then is the one to lay out, load fonts for and record in the history.
 */
function writtenPage({ graph }: EditorStore, args: UnknownRecord, otherwise: string): string {
  // `render` ignores `parent_id` when it replaces a layer, so the same order applies here.
  const place = args.replace_id ?? args.parent_id
  if (typeof place !== 'string') return otherwise
  return graph.closest(place, ({ type }) => type === 'CANVAS')?.id ?? otherwise
}

/** A tool that changes properties in one go, and so is one step that cannot fail halfway. */
async function runAtomic(call: ToolCall, def: ToolDef, figma: FigmaAPI): Promise<ToolOutcome> {
  const { args, session } = call
  const { store } = call.target
  const texts = session ? textsNamed(store, args) : new Map<string, string>()
  const label = AUTOMATION_UNDO_LABEL
  const result = await executeAtomicEditorTool(store, figma, def, args, { label })
  const now = textsNamed(store, args)
  const rewritten = [...texts.keys()].filter((id) => now.has(id) && now.get(id) !== texts.get(id))
  const written = targetNodeIds(store, args)
  const worked = workedLayers(store.graph, null, written)
  return {
    result,
    edited: true,
    edit: { created: [], written: rewritten },
    activity: { read: [], written, worked }
  }
}

/** A tool that builds, moves or removes layers: what it changes is recorded as one undo step. */
async function runRecorded(call: ToolCall, def: ToolDef, figma: FigmaAPI): Promise<ToolOutcome> {
  const { args, session, drawn } = call
  const { store } = call.target
  const pageId = writtenPage(store, args, figma.currentPageId)
  const run = () => runAgentMutation(store, pageId, () => def.execute(figma, args))
  // Tools for the view, such as those for the selection and the pages, leave the history alone.
  if (!toolChangesDocument(def)) return { result: await run(), edited: true, activity: NO_ACTIVITY }

  const outcome: ToolOutcome = { result: null, edited: true }
  // An agent's change keeps the page as it was, so it can be put back from its list.
  if (session) noteAgentEdit(store, sessionAgentName(store, session), pageId)
  // An agent's new layers stay hidden until the edit's reveal plays them in.
  const hold = session && !drawn ? holdAgentCreations(store) : null
  try {
    const label = automationUndoLabel(def.name)
    outcome.result = await executeWithDocumentUndo(store, pageId, label, run, (change) => {
      const worked = workedLayers(store.graph, change, targetNodeIds(store, args))
      outcome.activity = { read: [], written: writtenLayers(change), worked }
      if (!drawn) outcome.edit = agentEditFromChange(change)
    })
    return outcome
  } catch (error) {
    hold?.release()
    throw error
  } finally {
    hold?.stop()
  }
}

/** Ties what the tools ask of the app to the calling agent: its questions, status and marks. */
function connectHost(
  figma: FigmaAPI,
  { target: { store }, session }: ToolCall,
  outcome: () => void
) {
  const agentName = session && sessionAgentName(store, session)
  figma.askUser = (questions) => askInAIPanel(questions, agentName, session?.session ?? null)
  if (!session) return
  figma.commentAuthorName = agentName ?? undefined
  figma.setAgentStatus = (text) => setSessionStatus(store, session, text)
  figma.setAgentPlan = (sections) => setSessionPlan(store, session, sections)
  figma.finishWorking = (ids) => {
    outcome()
    return finishSessionWork(store, session, ids)
  }
}

/**
 * Runs a tool as MCP offers it. What an agent changes shows by its reveal and its work marks;
 * for anyone else, what changed flashes.
 */
export async function runTool(makeFigma: FigmaFactory, call: ToolCall): Promise<ToolOutcome> {
  const { target, name, args, session } = call
  const { store } = target
  const def = ALL_TOOLS.find((tool) => tool.name === name && isToolExposed(tool, 'mcp'))
  if (!def) throw new Error(`Unknown tool: ${name}`)
  // The app's own chats answer to the rights under their field, also in the reply under way;
  // an outside client has the tools Settings › MCP gives it.
  if (session && session.kind !== 'mcp') {
    const refusal = toolRefusal(def, { access: agentAccess.value, web: webAccess.value })
    if (refusal) throw new Error(refusal)
  }

  const libraries = useLibraryService()
  libraries.bindEditor(store)
  registerComponentCatalog(store.graph, libraries)
  if (def.requiresCanvasKit !== false) await store.loadCanvasKit()
  const figma = makeFigma(store, target.pageId)
  const marks = { released: false }
  connectHost(figma, call, () => (marks.released = true))

  if (!def.mutates) {
    const result = await def.execute(figma, args)
    // Letting go of layers is not reading them.
    return { result, edited: false, ...(marks.released && { activity: NO_ACTIVITY }) }
  }
  const run = isAtomicTool(def) ? runAtomic : runRecorded
  const outcome = await run(call, def, figma)
  store.requestRender()
  if (!session) store.flashNodes(resultNodeIds(outcome.result))
  if (finishesScreen(def, args, outcome.result)) {
    // The write is laid out and recorded by now, so the picture is of what the person sees.
    await store.loadCanvasKit()
    const pageId = writtenPage(store, args, target.pageId)
    outcome.screen = await showFinishedScreen(makeFigma(store, pageId), outcome.result)
  }
  return marks.released ? { ...outcome, activity: NO_ACTIVITY } : outcome
}
