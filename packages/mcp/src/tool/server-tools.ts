import type { InputRequiredResult } from '@modelcontextprotocol/server'
import { pick } from 'es-toolkit/object'
import * as v from 'valibot'

import { CODEGEN_PROMPT } from '@kalka/core/tools'

import { isJSONObject, type RPCJSONObject } from '#mcp/json'
import { ok, type MCPResult } from '#mcp/result'
import { decideUnsaved, type CallTarget, type DecisionSession } from '#mcp/tool/decisions'
import type { ClientRequestKind } from '#mcp/tool/interaction/client'
import type { ToolDescriptor } from '#mcp/tool/metadata'
import {
  NAME_LAYERS_DESCRIPTION,
  NAME_LAYERS_TOOL,
  nameLayers,
  nameLayersInput
} from '#mcp/tool/naming'
import type { SafePathResult } from '#mcp/tool/safe-path'
import type { MCPToolScope } from '#mcp/tool/scope'

/** What the app answered to a command that worked. */
export interface AppReply {
  result: unknown
  /** The document and page it ran on. */
  target?: unknown
}

/** One call of a tool, with what the tool may use to answer it. */
export interface ServerToolCall {
  target: CallTarget
  /** Runs a command in the app; throws what the app reports as an error. */
  send: (command: string, args?: RPCJSONObject) => Promise<AppReply>
  /** Resolves a path the client gave, refusing one outside the server's root. */
  file: (path: string | undefined) => Promise<SafePathResult | undefined>
  session: DecisionSession
  scope: MCPToolScope
  agent: unknown
}

type Answer = MCPResult | InputRequiredResult

/** A tool the server answers by itself or with commands of the app, rather than one of Core's. */
export interface ServerTool extends Omit<ToolDescriptor, 'enabled'> {
  /** The description clients read, where it depends on whether the server has a root. */
  describe?: (hasRoot: boolean) => string
  /** Without a root for files, `path` is left out. */
  input: v.ObjectEntries
  /** Listed only to clients that can be asked for this. */
  requires?: ClientRequestKind
  run: (args: RPCJSONObject, call: ServerToolCall) => Promise<Answer>
}

type ToolSpec<Entries extends v.ObjectEntries> = Omit<
  ServerTool,
  'input' | 'run' | 'availability'
> & {
  availability?: ServerTool['availability']
  input: Entries
  run: (
    args: v.InferOutput<v.ObjectSchema<Entries, undefined>>,
    call: ServerToolCall
  ) => Promise<Answer>
}

function serverTool<Entries extends v.ObjectEntries>(spec: ToolSpec<Entries>): ServerTool {
  // The SDK checks the arguments against `input` before it calls the tool.
  return { availability: 'default', ...spec, run: spec.run as ServerTool['run'] }
}

const described = (about: string) => v.pipe(v.string(), v.description(about))
const filePath = (about: string) => v.pipe(v.string(), v.minLength(1), v.description(about))

/** The arguments that name the document and page a call is for. */
export const targetInput = {
  document_id: v.optional(described('ID of the document to work on (default: the one in front)')),
  page_id: v.optional(described('ID of the page to work on (default: the one that is open)'))
}

/** `facts` as the result, with the document the app ran the command on. */
const report = (facts: RPCJSONObject, { target }: AppReply): MCPResult =>
  ok(target ? { ...facts, target } : facts)

/** An undo or redo step, which the app takes back only when it came from an agent. */
const historyTool = (name: 'undo' | 'redo', description: string): ServerTool =>
  serverTool({
    name,
    description,
    effect: 'write',
    capabilities: ['document:write'],
    input: targetInput,
    async run(_args, { send, target }) {
      const reply = await send(name, { ...target })
      return report(isJSONObject(reply.result) ? reply.result : {}, reply)
    }
  })

interface TabToolSpec extends Pick<ServerTool, 'name' | 'description' | 'effect' | 'capabilities'> {
  path: v.GenericSchema<string | undefined>
  /** The answer once the app has done it. */
  done: RPCJSONObject
}

/** A tool that opens a tab, for a file inside the server's root. */
const tabTool = ({ path, done, ...spec }: TabToolSpec): ServerTool =>
  serverTool({
    ...spec,
    availability: 'filesystem',
    input: { path, ...targetInput },
    async run(args, { send, target, file }) {
      const realPath = (await file(args.path))?.realPath
      return report(done, await send(spec.name, { ...target, path: realPath }))
    }
  })

/** A command of the app that only reads, whose result is the answer. */
const lookupTool = (spec: Pick<ServerTool, 'name' | 'description' | 'capabilities'>): ServerTool =>
  serverTool({
    ...spec,
    effect: 'read',
    input: {},
    run: async (_args, { send }) => ok((await send(spec.name)).result ?? {})
  })

const SAVES = 'Save the document: as .fig, or in the .kalka format when the path ends in .kalka.'

/** In the order clients list them, after Core's tools. */
export const SERVER_TOOLS: readonly ServerTool[] = [
  lookupTool({
    name: 'list_documents',
    description:
      'List the documents open in Kalka, one for each tab: ID, file, pages, and the page that is open.',
    capabilities: ['document:read']
  }),
  serverTool({
    name: 'save_file',
    description: `${SAVES} A path must be inside the MCP root.`,
    describe: (hasRoot) =>
      hasRoot
        ? `${SAVES} Without a path it goes where it was; a path must be inside the MCP root.`
        : `${SAVES} It goes where it was, or the user is asked where when it was never saved.`,
    effect: 'write',
    capabilities: ['document:read', 'filesystem:write'],
    input: {
      path: v.optional(filePath('Where to save it, absolute or relative to the MCP root')),
      ...targetInput
    },
    async run(args, { send, target, file }) {
      const path = await file(args.path)
      const reply = await send('save_file', { ...target, path: path?.realPath })
      return report({ saved: true, path: path?.resolved }, reply)
    }
  }),
  tabTool({
    name: 'open_file',
    description: 'Open a design file (.fig or .pen) in a new tab. It must be inside the MCP root.',
    effect: 'read',
    capabilities: ['filesystem:read', 'document:read'],
    path: filePath('The file, absolute or relative to the MCP root'),
    done: { opened: true }
  }),
  tabTool({
    name: 'new_document',
    description:
      'Start an empty document in a new tab. With a path, inside the MCP root, it is saved there too.',
    effect: 'write',
    capabilities: ['document:write', 'filesystem:write'],
    path: v.optional(filePath('Where to save it, absolute or relative to the MCP root')),
    done: { created: true }
  }),
  serverTool({
    name: 'close_file',
    description:
      'Close the tab of a document. The user is not asked anything in the app, so when changes would be lost it refuses, until unsaved says to save or discard them.',
    effect: 'write',
    capabilities: ['document:write', 'filesystem:write'],
    input: {
      unsaved: v.optional(
        v.pipe(
          v.picklist(['error', 'save', 'discard']),
          v.description('Changes that are not saved: save them, discard them, or refuse (error)')
        )
      ),
      ...targetInput,
      path: v.optional(filePath('Where to save a document that never was, inside the MCP root'))
    },
    async run(args, { send, target, file, session }) {
      const path = await file(args.path)
      let { unsaved } = args
      if (!unsaved) {
        const decision = await decideUnsaved(session, target, path !== undefined)
        if (!decision.proceed) return decision.result
        unsaved = decision.args.unsaved
      }
      const reply = await send('close_file', { ...target, unsaved, path: path?.realPath })
      const closed = isJSONObject(reply.result) && reply.result.closed === true
      return report({ closed }, reply)
    }
  }),
  serverTool({
    name: 'activate_document',
    description:
      'Show a document in the app, by bringing its tab to the front, and one of its pages if you like.',
    effect: 'read',
    capabilities: ['document:read'],
    input: { ...targetInput, document_id: described('ID of the document, from list_documents') },
    run: async (_args, { send, target }) =>
      report({ activated: true }, await send('activate_document', { ...target }))
  }),
  historyTool(
    'undo',
    "Take back the last change an agent or the CLI made to a document. It fails when the user has changed something since, and never undoes the user's own work."
  ),
  historyTool(
    'redo',
    'Bring back the change that undo has just taken back. It fails when the last thing undone was a change of the user.'
  ),
  lookupTool({
    name: 'get_settings',
    description:
      'Read the settings of the app: looks, language and animations; snapping, canvas and recovery; the Code panel and design checks; the AI model, how hard it thinks, and how the chat behaves.',
    capabilities: ['settings:read']
  }),
  lookupTool({
    name: 'list_settings',
    description:
      'List the settings that update_settings can change, as dotted keys, each with its value now and the values it can take. Model profiles are given by ID, with their names.',
    capabilities: ['settings:read']
  }),
  serverTool({
    name: 'update_settings',
    description:
      'Change settings of the app; the change shows at once. Send only what changes, nested as get_settings returns it, and get it back when it is done. ai.designModel takes the ID of a model profile. Keys, connections, storage and what tools may do can only be changed by the user.',
    effect: 'write',
    capabilities: ['settings:write'],
    input: {
      settings: v.pipe(
        v.record(v.string(), v.unknown()),
        v.description(
          'The settings to change, such as {"appearance":{"theme":"dark"},"ai":{"thinkingLevel":"low"}}. A key or value that does not exist is refused.'
        )
      )
    },
    async run({ settings }, { send }) {
      await send('update_settings', { settings })
      // The patch alone: a client kept from get_settings must not read them this way.
      return ok({ updated: settings })
    }
  }),
  serverTool({
    name: NAME_LAYERS_TOOL,
    description: NAME_LAYERS_DESCRIPTION,
    effect: 'write',
    capabilities: ['document:read', 'document:write'],
    requires: 'sampling',
    input: { ...nameLayersInput, ...targetInput },
    run: (args, { session, target, scope, agent }) =>
      nameLayers({ session, target, args: pick(args, ['root_id', 'apply']), scope, agent })
  }),
  serverTool({
    name: 'get_codegen_prompt',
    description: 'Read how to turn a design into good frontend code. Do so before you write any.',
    effect: 'read',
    capabilities: [],
    input: {},
    run: async () => ok({ prompt: CODEGEN_PROMPT })
  })
]
