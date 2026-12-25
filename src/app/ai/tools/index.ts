import { tool } from 'ai'
import { isPlainObject } from 'es-toolkit'
import { toRaw } from 'vue'

import {
  graphFromPageSnapshot,
  isEmptyDocumentChange,
  type DocumentChange
} from '@kalka/core/editor'
import type { FigmaAPI } from '@kalka/core/figma-api'
import {
  finishesScreen,
  registerComponentCatalog,
  showFinishedScreen,
  isAtomicTool,
  toolChangesDocument,
  toolsToAI,
  type ToolDef
} from '@kalka/core/tools'
import type { UndoEntry } from '@kalka/scene-graph/undo'

import { askInAIPanel } from '@/app/ai/questions/ask'
import { targetNodeIds, touchedNodeIds } from '@/app/automation/agents'
import { attachCanvasKit, makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { executeAtomicEditorTool, runAgentMutation } from '@/app/automation/execution/editor'
import { recordToolCompleted, type AIDiagnosticContext } from '@/app/diagnostics/events/ai'
import { noteAgentEdit } from '@/app/document/versions/bursts'
import type { EditorStore } from '@/app/editor/active-store'
import { useLibraryService } from '@/app/libraries'
import { workedLayers, writtenLayers } from '@/app/presence/activity'
import { frameHeldMessage, heldByOtherAgent } from '@/app/presence/claims'
import { agentEditFromChange, holdAgentCreations } from '@/app/presence/edit-effect'
import { documentEditLock } from '@/app/runtime/mutex'

import { aiToolDefinitions } from './catalog'
import { recordToolChange } from './changes/capture'
import {
  aiUndoLabel,
  currentRun,
  LEAD_LANE,
  runAgentId,
  finishRunWork,
  runAgentName,
  setRunPlan,
  setRunStatus,
  markRunChange,
  markRunWork,
  moveRunToPage,
  recordRunBaseline,
  recordRunReads,
  recordRunUndoEntry,
  recordRunWrites,
  runBaseline,
  runPageId,
  showRunEdit,
  stepBudget,
  takeRunUndoNote
} from './run'

export {
  currentRun,
  didHitStepLimit,
  dropLane,
  endRun,
  LEAD_LANE,
  markRunPreview,
  recordStep,
  runAgentId,
  runPageId,
  runUndoEntries,
  startRun
} from './run'

/**
 * A result with the run's note about edits the user undid meanwhile, so the model does not
 * build on them; other results stay as they are.
 */
function withUndoNote(result: unknown, note: string): unknown {
  if (!note) return result
  return isPlainObject(result) ? { ...result, undoNote: note } : { result, undoNote: note }
}

/** One call of a tool, as the agent made it. */
interface AgentCall {
  toolCallId: string
  def: ToolDef
  args: Record<string, unknown>
  figma: FigmaAPI
}

/**
 * The tools a chat's agent calls. `lane` is the agent's: the main chat's, or a named agent's,
 * whose runs, edits and presence stay apart from the others'.
 */
export function createAITools(
  store: EditorStore,
  diagnosticContext?: AIDiagnosticContext,
  lane = LEAD_LANE,
  htmlPreview?: { showing(id: string): boolean; finish(id: string): void }
) {
  // Shared with the document's other agents: their recorded page changes must not overlap.
  const myTurnToEdit = documentEditLock(toRaw(store))
  const libraries = useLibraryService()
  libraries.bindEditor(store)
  registerComponentCatalog(store.graph, libraries)

  /** Atomic tools make their own step of the undo history; the others edit the page freely. */
  const runTool = ({ def, figma, args }: AgentCall, pageId: string): Promise<unknown> =>
    isAtomicTool(def)
      ? executeAtomicEditorTool(store, figma, def, args, { label: 'AI' })
      : runAgentMutation(store, pageId, () => def.execute(figma, args))

  /** Refuses an edit inside a frame another agent is building, naming that agent. */
  function frameHeldError(args: Record<string, unknown>): { error: string } | null {
    const parent = typeof args.parent_id === 'string' ? [args.parent_id] : []
    const targets = [...targetNodeIds(store, args), ...parent]
    const held = heldByOtherAgent(store, runAgentId(store, lane), targets)
    return held ? { error: frameHeldMessage(held) } : null
  }

  function beginDocumentEdit(run: ReturnType<typeof currentRun>, pageId: string): void {
    // The first edit keeps the whole page for changeBaseline and the agent's versions list.
    if (!run.baselines.has(pageId)) recordRunBaseline(run, store.snapshotPage(pageId))
    noteAgentEdit(store, runAgentName(store, lane) ?? 'Agent', pageId)
  }

  async function executeRead({ def, figma, args, toolCallId }: AgentCall) {
    const run = currentRun(store, lane)
    // Set by the host hook, which TypeScript cannot see run.
    const work = { released: false }
    figma.finishWorking = (ids) => {
      work.released = true
      return finishRunWork(store, ids, lane)
    }
    figma.setAgentStatus = (text) => setRunStatus(store, text, lane)
    figma.setAgentPlan = (sections) => setRunPlan(store, sections, lane)
    figma.commentAuthorName = runAgentName(store, lane)
    figma.askUser = async (questions) => {
      // Stopped before it asked: nobody would read the answers.
      if (!run.active) return null
      run.askingCalls.add(toolCallId)
      return askInAIPanel(questions, runAgentName(store, lane) ?? null, toolCallId)
    }
    const result = await def.execute(figma, args)
    // Letting go of layers is not reading them.
    if (!work.released) recordRunReads(store, touchedNodeIds(store, args, result), lane)
    return result
  }

  /** Files an edit under its call: in the undo history, the transcript, and the agent's work. */
  function recordEdit(
    run: ReturnType<typeof currentRun>,
    { def, args, toolCallId }: AgentCall,
    change: DocumentChange,
    { undoBefore, previewed }: { undoBefore: UndoEntry | undefined; previewed: boolean }
  ): void {
    const changed = !isEmptyDocumentChange(change)
    if (changed) run.changedCalls.add(toolCallId)
    // An edit that changed nothing leaves no step to undo.
    if (changed && !isAtomicTool(def)) {
      store.pushUndoStep({
        label: aiUndoLabel(def.name),
        forward: () => store.restoreDocumentChange(change, 'after'),
        inverse: () => store.restoreDocumentChange(change, 'before')
      })
    }
    // Whoever pushed it, the step carries the tool's label: that is how it is known as the run's.
    recordRunUndoEntry(store, run, { tool: def.name, toolCallId }, undoBefore)
    // The selection, the viewport and the page shown are not part of the document.
    if (!toolChangesDocument(def)) return
    try {
      recordToolChange(store, toolCallId, change)
    } catch (error) {
      // Only its review is lost: the edit stands, and can be undone.
      console.warn('Could not record AI tool change', error)
    }
    const written = writtenLayers(change)
    const worked = workedLayers(store.graph, change, targetNodeIds(store, args))
    recordRunWrites(store, { written, worked }, lane)
    if (!previewed) showRunEdit(store, agentEditFromChange(change), lane)
    // The agent shows where it edited, even on another page; layers the result names
    // refine this once the call returns.
    markRunChange(store, change, lane)
  }

  /** Runs one call; an edit is snapshotted, recorded for undo, and shown where it happened. */
  async function execute(call: AgentCall): Promise<unknown> {
    const { def, figma, args, toolCallId } = call
    if (!def.mutates) return executeRead(call)
    const pageId = figma.currentPageId
    const edits = toolChangesDocument(def)
    // The call belongs to the reply that made it, even if a later one starts meanwhile.
    const run = currentRun(store, lane)
    // Another agent is building the frame this call edits: it waits or works elsewhere.
    const held = edits ? frameHeldError(args) : null
    if (held) return held
    // Models may call several tools at once. Each edit is compared with a snapshot of the page, so
    // they go one after another.
    const release = await myTurnToEdit()
    // Stopped while waiting for its turn: the reply is over, so nothing more is edited.
    if (!run.active) {
      release()
      return { error: 'Stopped before this call ran; nothing was changed.' }
    }
    run.beginTool()
    if (edits) beginDocumentEdit(run, pageId)
    const undoBefore = store.undo.peekUndo()
    const finishChange = store.captureDocumentChange(pageId)
    // The agent's new layers stay hidden until the edit's reveal plays them in.
    const previewed = htmlPreview?.showing(toolCallId) ?? false
    const hold = edits && !previewed ? holdAgentCreations(store) : null
    try {
      return await runTool(call, pageId)
    } catch (error) {
      hold?.release()
      throw error
    } finally {
      hold?.stop()
      recordEdit(run, call, finishChange(), { undoBefore, previewed })
      try {
        // When the tool changed page, later calls and the person's view go to the new one.
        if (figma.currentPageId !== pageId) {
          await moveRunToPage(store, run, figma.currentPageId, lane)
        }
      } finally {
        release()
        run.endTool()
      }
    }
  }

  /** A write that ends the screen shows it in its result, and lets go of the layers. */
  async function finishScreen({ def, figma, args }: AgentCall, result: unknown): Promise<unknown> {
    if (!finishesScreen(def, args, result)) return result
    await attachCanvasKit(store, figma)
    const screen = await showFinishedScreen(figma, result)
    finishRunWork(store, null, lane)
    return screen?.result ?? result
  }

  /** What a call works through: the page its run is on, and how that page was before the run. */
  function figmaOfRun(): FigmaAPI {
    const figma = makeFigmaFromStore(store, runPageId(store, lane))
    figma.changeBaseline = (pageId) => {
      const baseline = runBaseline(store, pageId, lane)
      return baseline ? graphFromPageSnapshot(store.graph, baseline) : null
    }
    return figma
  }

  return toolsToAI(
    aiToolDefinitions,
    {
      getFigma: figmaOfRun,
      executeTool: async (def, figma, args, { toolCallId }) => {
        try {
          if (def.requiresCanvasKit !== false) await attachCanvasKit(store, figma)
          const call = { def, figma, args, toolCallId }
          return withUndoNote(
            await finishScreen(call, await execute(call)),
            takeRunUndoNote(store, currentRun(store, lane))
          )
        } finally {
          if (def.name === 'write_html') htmlPreview?.finish(toolCallId)
        }
      },
      onAfterExecute: (def) => {
        if (def.mutates && !isAtomicTool(def)) store.requestRender()
      },
      onFlashNodes: (nodeIds) => {
        // The reveal and the work marks show the edit; the agent ends up pointing at it.
        markRunWork(store, nodeIds, lane)
      },
      onToolLog: ({ tool: name, durationMs, mutates, error, cause }) => {
        const completed = { tool: name, durationMs, mutates, failed: Boolean(error) }
        recordToolCompleted(completed, diagnosticContext, cause)
      },
      getStepBudget: () => stepBudget(store, lane)
    },
    { tool }
  )
}
