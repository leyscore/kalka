import { omit } from 'es-toolkit/object'

import { executeRPCCommand } from '@kalka/core/rpc'

import { endAgentSession } from '@/app/automation/agents'
import {
  activateDocument,
  readSettings,
  redo,
  settingsCatalog,
  undo,
  writeSettings
} from '@/app/automation/bridge/app-handlers'
import { createAutomationEvalHandler } from '@/app/automation/bridge/eval-handler'
import { exportImage, exportJSX } from '@/app/automation/bridge/export-handlers'
import type { FigmaFactory } from '@/app/automation/bridge/figma-factory'
import {
  closeDocument,
  newDocument,
  openDocument,
  saveDocument
} from '@/app/automation/bridge/file-handlers'
import { describeSelection } from '@/app/automation/bridge/selection-handler'
import {
  answerFrom,
  isUnknownRecord,
  listAutomationDocuments,
  resolveAutomationTarget,
  type AutomationTarget,
  type UnknownRecord
} from '@/app/automation/bridge/target'
import { createAutomationToolHandler } from '@/app/automation/bridge/tool-handlers'
import type { EditorStore } from '@/app/editor/active-store'

/** Commands on the app rather than on a document. */
const APP_COMMANDS = new Map<string, (store: EditorStore, args: unknown) => unknown>([
  ['list_documents', (store) => ({ documents: listAutomationDocuments(store) })],
  ['get_settings', readSettings],
  ['list_settings', settingsCatalog],
  ['update_settings', (_store, args) => writeSettings(args)],
  [
    'agent_session_closed',
    (_store, args) => {
      const session = isUnknownRecord(args) && args.session
      if (typeof session === 'string') endAgentSession(session)
      return null
    }
  ]
])

/** Commands that bring up another document, which their answer is about. */
const OPENING_COMMANDS = new Map<string, (args: unknown) => Promise<OpenedDocument>>([
  ['open_file', openDocument],
  ['new_document', newDocument]
])

interface OpenedDocument {
  target: AutomationTarget
  result: unknown
}

type DocumentCommand = (target: AutomationTarget, args: UnknownRecord) => unknown

/**
 * Runs what MCP and the CLI ask of the app. Any command it does not list is one of the document's
 * read commands, which `@kalka/core/rpc` answers the same way for a file.
 */
export function createAutomationCommandHandlers(makeFigma: FigmaFactory) {
  const documentCommands = new Map<string, DocumentCommand>([
    ['eval', createAutomationEvalHandler(makeFigma)],
    ['tool', createAutomationToolHandler(makeFigma)],
    ['export', exportImage],
    ['export_jsx', exportJSX],
    ['selection', describeSelection],
    ['activate_document', activateDocument],
    ['save_file', saveDocument],
    ['close_file', closeDocument],
    ['undo', undo],
    ['redo', redo]
  ])

  /** Runs a command on a page, once its layers are in: a page never shown is not loaded yet. */
  async function handleTargetCommand(
    ...[target, command, args]: [AutomationTarget, name: string, args: UnknownRecord]
  ): Promise<unknown> {
    const loaded = await target.store.preparePageNodes(target.pageId)
    if (!loaded) throw new Error(`Page "${target.pageId}" was closed before it finished loading`)
    const run = documentCommands.get(command)
    const result = run
      ? await run(target, args)
      : executeRPCCommand(target.store.graph, command, args)
    return answerFrom(target, result)
  }

  async function handleRequest(store: EditorStore, command: string, args: unknown) {
    const forApp = APP_COMMANDS.get(command)
    if (forApp) return { ok: true, result: forApp(store, args) }

    const given = isUnknownRecord(args) ? args : {}
    const open = OPENING_COMMANDS.get(command)
    if (open) {
      // The app must have a document in front, though the command leaves it alone.
      resolveAutomationTarget(store)
      const { target, result } = await open(args)
      return answerFrom(target, result)
    }
    const target = resolveAutomationTarget(store, given)
    return handleTargetCommand(target, command, omit(given, ['document_id', 'page_id']))
  }

  return { handleRequest, handleTargetCommand }
}
