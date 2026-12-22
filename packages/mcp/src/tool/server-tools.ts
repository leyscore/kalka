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
  document_id: v.optional(described('Optional Kalka document/tab ID to target')),
  page_id: v.optional(described('Optional page ID to target within the document'))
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

/** A command of the app that only reads, whose result is the answer. */
const lookupTool = (spec: Pick<ServerTool, 'name' | 'description' | 'capabilities'>): ServerTool =>
  serverTool({
    ...spec,
    effect: 'read',
    input: {},
    run: async (_args, { send }) => ok((await send(spec.name)).result ?? {})
  })

const SAVES =
  'Save the current document to disk as a .fig file, or a .kalka file for a path ending in .kalka.'

/** In the order clients list them, after Core's tools. */
export const SERVER_TOOLS: readonly ServerTool[] = [
  lookupTool({
    name: 'list_documents',
    description:
      'List open Kalka documents/tabs with their IDs, file paths, current pages, and pages.',
    capabilities: ['document:read']
  }),
  serverTool({
    name: 'save_file',
    description: `${SAVES} An optional path must stay inside the configured MCP root.`,
    describe: (hasRoot) =>
      hasRoot
        ? `${SAVES} If path is provided, it must be inside the configured MCP root.`
        : `${SAVES} Uses the existing file path if available, otherwise prompts for a location.`,
    effect: 'write',
    capabilities: ['document:read', 'filesystem:write'],
    input: {
      path: v.optional(filePath('Path for the .fig file, absolute or relative to the MCP root')),
      ...targetInput
    },
    async run(args, { send, target, file }) {
      const path = await file(args.path)
      const reply = await send('save_file', { ...target, path: path?.realPath })
      return report({ saved: true, path: path?.resolved }, reply)
    }
  }),
  serverTool({
    name: 'open_file',
    description: 'Open a .fig or .pen file from inside the configured MCP root.',
    effect: 'read',
    availability: 'filesystem',
    capabilities: ['filesystem:read', 'document:read'],
    input: {
      path: filePath('Path to the design file, absolute or relative to the MCP root'),
      ...targetInput
    },
    async run(args, { send, target, file }) {
      const path = await file(args.path)
      return report({ opened: true }, await send('open_file', { ...target, path: path?.realPath }))
    }
  }),
  serverTool({
    name: 'new_document',
    description:
      'Create a new empty document with an optional save path inside the configured MCP root.',
    effect: 'write',
    availability: 'filesystem',
    capabilities: ['document:write', 'filesystem:write'],
    input: {
      path: v.optional(filePath('Path for the new file, absolute or relative to the MCP root')),
      ...targetInput
    },
    async run(args, { send, target, file }) {
      const path = await file(args.path)
      const reply = await send('new_document', { ...target, path: path?.realPath })
      return report({ created: true }, reply)
    }
  }),
  serverTool({
    name: 'close_file',
    description:
      'Close an open document tab. With unsaved changes it fails unless unsaved is "save" or "discard"; it never prompts in the app.',
    effect: 'write',
    capabilities: ['document:write', 'filesystem:write'],
    input: {
      unsaved: v.optional(
        v.pipe(
          v.picklist(['error', 'save', 'discard']),
          v.description(
            'What to do with unsaved changes: "error" (default) fails, "save" saves first, "discard" drops them'
          )
        )
      ),
      ...targetInput,
      path: v.optional(
        filePath('With unsaved "save": .fig path for a document never saved, inside the MCP root')
      )
    },
    async run(args, { send, target, file, session }) {
      const path = await file(args.path)
      let { unsaved } = args
      if (!unsaved) {
        const decision = await decideUnsaved(session, target, path !== undefined)
        if (!decision.proceed) return decision.result
        unsaved = decision.args.unsaved
      }
      const reply = await send('close_file', {
        ...target,
        unsaved,
        path: path?.realPath
      })
      const closed = isJSONObject(reply.result) && reply.result.closed === true
      return report({ closed }, reply)
    }
  }),
  serverTool({
    name: 'activate_document',
    description:
      'Bring an open document tab to the front in the app, optionally switching it to a page.',
    effect: 'read',
    capabilities: ['document:read'],
    input: { ...targetInput, document_id: described('Document/tab ID from list_documents') },
    run: async (_args, { send, target }) =>
      report({ activated: true }, await send('activate_document', { ...target }))
  }),
  historyTool(
    'undo',
    "Undo the newest change made through MCP or the CLI in a document. Fails if the newest change was made in the editor, so the user's work is never reverted."
  ),
  historyTool(
    'redo',
    'Redo the newest change undone through MCP or the CLI. Fails if the newest undone change was made in the editor.'
  ),
  lookupTool({
    name: 'get_settings',
    description:
      'Read app settings: appearance (theme, language, animations), snapping, canvas rendering, recovery, AI chat (follow agents, reasoning display, step limit), AI model and thinking level, Code panel, and design check preferences.',
    capabilities: ['settings:read']
  }),
  lookupTool({
    name: 'list_settings',
    description:
      'List every setting update_settings accepts, by dotted key, with its current value and accepted values (model profiles by ID with their names).',
    capabilities: ['settings:read']
  }),
  serverTool({
    name: 'update_settings',
    description:
      'Change app settings live with a partial object shaped like get_settings output. Returns the applied patch. ai.designModel picks one of the configured model profiles; credentials, model connections, MCP connections, storage, and tool access are not exposed.',
    effect: 'write',
    capabilities: ['settings:write'],
    input: {
      settings: v.pipe(
        v.record(v.string(), v.unknown()),
        v.description(
          'Partial settings, e.g. {"appearance":{"theme":"light"},"chat":{"followAgents":false},"ai":{"thinkingLevel":"high"}}. Unknown keys and invalid values are rejected.'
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
    description: 'Get design-to-code generation guidelines. Call before generating frontend code.',
    effect: 'read',
    capabilities: [],
    input: {},
    run: async () => ok({ prompt: CODEGEN_PROMPT })
  })
]
