import { resolve } from 'node:path'

import type {
  InputRequiredResult,
  McpServer,
  RegisteredTool,
  ServerContext
} from '@modelcontextprotocol/server'
// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { toStandardJsonSchema as toStandardJSONSchema } from '@valibot/to-json-schema'
import { omit } from 'es-toolkit/object'
import * as v from 'valibot'

import { returnsFile, toolInputFor, type ToolDef } from '@kalka/core/tools'

import { isJSONObject, type RPCJSONObject, type RPCSender } from '#mcp/json'
import { fail, ok, type MCPResult } from '#mcp/result'
import { toolAnnotations } from '#mcp/tool/annotations'
import { confirmCoreTool, type CallTarget, type DecisionSession } from '#mcp/tool/decisions'
import { withFileOutputHint, withoutOutputPath, writesFiles } from '#mcp/tool/file-output'
import { clientCan, type ClientRequestKind } from '#mcp/tool/interaction/client'
import {
  describeCoreTool,
  describeServerTool,
  getMCPToolDefinitions,
  getServerTools
} from '#mcp/tool/manifest'
import type { MCPAgentSession, ToolDescriptor, ToolPolicy } from '#mcp/tool/metadata'
import { isToolEnabled } from '#mcp/tool/policy'
import {
  documentTarget,
  fileDeliveryInput,
  fileResult,
  isFileResult,
  withDocument
} from '#mcp/tool/response'
import { resolveSafePath } from '#mcp/tool/safe-path'
import { SELECTION_SCOPE_FILE_OUTPUT_ERROR } from '#mcp/tool/scope'
import { targetInput, type AppReply, type ServerTool } from '#mcp/tool/server-tools'
import {
  FIND_TOOLS,
  RUN_TOOL,
  SHORT_LIST_TOOLS,
  findTools,
  findToolsInput,
  runToolInput,
  type MCPToolList
} from '#mcp/tool/short-list'
import { writeToolOutput } from '#mcp/tool/write-output'

export type MCPToolSettled = (context: ServerContext) => Promise<void>

export interface RegisterToolsOptions {
  /** How to reach the app, and whom the app sees at work there. */
  sendRPC: RPCSender
  agentSession?: MCPAgentSession
  /** The folder tools may read and write files in; without one they touch no file. */
  mcpRoot?: string | null
  policy: ToolPolicy
  /** Lists every tool (default), or the ones a design needs with a search for the others. */
  toolList?: MCPToolList
  /**
   * Whether the transport can carry a request from the server while a tool call is open, which
   * asking the user (elicitation) or the client's model (sampling) needs. Defaults to true; an HTTP
   * session that answers with plain JSON cannot.
   */
  transportCarriesRequests?: boolean
  /** Transport cleanup after a tool call settles, including a cancelled one. */
  onToolSettled?: MCPToolSettled
}

/** The tools registered on one MCP server, which can follow a later change of policy. */
export interface ToolRegistration {
  /**
   * Lists and serves the tools `policy` enables, adding and removing only the ones that change; the
   * server then tells a connected client that its tool list changed.
   */
  applyPolicy: (policy: ToolPolicy) => void
}

/** A tool as the MCP SDK takes it, listed or not. */
interface Offer {
  descriptor: ToolDescriptor
  description: string
  input: v.ObjectEntries
  requires?: ClientRequestKind
  answer: (args: RPCJSONObject, context: ServerContext) => Promise<MCPResult | InputRequiredResult>
}

/** What the calls of one MCP server share. */
interface Workplace {
  root: string | null
  scope: () => ToolPolicy['scope']
  sendRPC: RPCSender
  /** Who calls, as the app shows it: the session, and the client's name once it has given it. */
  agent: () => unknown
  session: (ctx: ServerContext) => DecisionSession
}

/**
 * Tools a remote agent is not offered. `use_figma` runs any Plugin API script, which agent
 * directories ask to see as separate tools; agents on this computer keep it.
 */
const LOCAL_ONLY_TOOLS: ReadonlySet<string> = new Set(['use_figma'])

/**
 * The tools every new design calls. Clients with a tool search keep a server's tools out of the
 * model's sight until it searches for them; Claude Code lists these from the start, which saves
 * the turns that would only look them up.
 */
const FIRST_TOOLS: ReadonlySet<string> = new Set([
  'get_design_guide',
  'write_html',
  'get_screenshot',
  'batch_update',
  'finish_working_on_nodes'
])

export function registerTools(
  mcpServer: McpServer,
  options: RegisterToolsOptions
): ToolRegistration {
  const { sendRPC, agentSession, transportCarriesRequests = true } = options
  // An agent that only looks writes no file either.
  const root = options.mcpRoot && !agentSession?.readOnly ? resolve(options.mcpRoot) : null
  let { policy } = options
  const workplace: Workplace = {
    root,
    // Read at each call, so that a new policy reaches the tools already listed.
    scope: () => policy.scope,
    sendRPC,
    agent: () =>
      agentSession && {
        session: agentSession.id,
        kind: agentSession.kind,
        client: mcpServer.server.getClientVersion()?.name
      },
    session: (ctx) => ({ server: mcpServer, ctx, sendRPC, transportCarriesRequests })
  }
  const offers = [
    ...getMCPToolDefinitions().map((def) => coreOffer(def, workplace)),
    ...getServerTools(root !== null).map((tool) => serverOffer(tool, workplace))
  ]
  const unlisted = () =>
    offers.filter((offer) => isOffered(offer) && !SHORT_LIST_TOOLS.has(offer.descriptor.name))
  const searchOffers = toolSearchOffers(unlisted)
  // The selection scope has a handful of tools, all of them listed.
  const isShort = () => options.toolList === 'short' && policy.scope === 'document'

  const isOffered = ({ descriptor, requires }: Offer) =>
    isToolEnabled(descriptor, policy) &&
    !(agentSession?.readOnly && !toolAnnotations(descriptor).readOnlyHint) &&
    !(agentSession?.remote && LOCAL_ONLY_TOOLS.has(descriptor.name)) &&
    (!requires || clientCan(mcpServer, requires, transportCarriesRequests))

  const isListed = (offer: Offer) => {
    if (searchOffers.includes(offer)) return isShort()
    return isOffered(offer) && (!isShort() || SHORT_LIST_TOOLS.has(offer.descriptor.name))
  }

  const register = ({ descriptor, description, input, answer }: Offer) =>
    mcpServer.registerTool(
      descriptor.name,
      {
        description,
        inputSchema: toStandardJSONSchema(v.strictObject(input)),
        annotations: toolAnnotations(descriptor, {
          writesFiles: root !== null && writesFiles(descriptor.name)
        }),
        _meta: {
          'kalka/capabilities': descriptor.capabilities,
          ...(FIRST_TOOLS.has(descriptor.name) && { 'anthropic/alwaysLoad': true })
        }
      },
      async (args, context) => {
        try {
          return await answer(args, context)
        } catch (error) {
          return fail(error)
        } finally {
          await options.onToolSettled?.(context)
        }
      }
    )

  const registered = new Map<Offer, RegisteredTool>()
  const applyPolicy = (next: ToolPolicy) => {
    policy = next
    for (const offer of [...offers, ...searchOffers]) {
      const current = registered.get(offer)
      if (!isListed(offer)) {
        current?.remove()
        registered.delete(offer)
      } else if (!current) registered.set(offer, register(offer))
    }
  }
  applyPolicy(policy)

  // What the client can do is known from its handshake, which comes after this.
  const sdkInitialized = mcpServer.server.oninitialized
  mcpServer.server.oninitialized = () => {
    sdkInitialized?.()
    applyPolicy(policy)
  }
  return { applyPolicy }
}

/** `find_tools` and `run_tool`, which reach the tools a short list leaves out. */
function toolSearchOffers(unlisted: () => Offer[]): Offer[] {
  return [
    {
      descriptor: FIND_TOOLS,
      description: FIND_TOOLS.description,
      input: findToolsInput,
      answer: async (args) => {
        const { query } = v.parse(v.strictObject(findToolsInput), args)
        return ok(findTools(unlisted(), query), FIND_TOOLS.name)
      }
    },
    {
      descriptor: RUN_TOOL,
      description: RUN_TOOL.description,
      input: runToolInput,
      async answer(given, context) {
        const { name, arguments: args = {} } = v.parse(v.strictObject(runToolInput), given)
        const offer = unlisted().find(({ descriptor }) => descriptor.name === name)
        if (!offer) {
          throw new Error(
            SHORT_LIST_TOOLS.has(name)
              ? `${name} is in your own list: call it directly`
              : `No tool is named "${name}": search with ${FIND_TOOLS.name}`
          )
        }
        const parsed = v.safeParse(v.strictObject(offer.input), args)
        if (parsed.success) return offer.answer(parsed.output, context)
        throw new Error(`Invalid arguments for ${name}:\n${v.summarize(parsed.issues)}`)
      }
    }
  ]
}

/** What the app answered, when it did not report an error. */
async function replyTo(sent: Promise<unknown>): Promise<AppReply & { asset?: unknown }> {
  const reply = await sent
  if (!isJSONObject(reply)) return { result: undefined }
  if (reply.ok !== false) return { ...reply, result: reply.result }
  throw new Error(typeof reply.error === 'string' ? reply.error : 'RPC failed')
}

/** The document and page a call names, apart from its other arguments. */
function splitTarget({ document_id, page_id, ...args }: RPCJSONObject) {
  const target: CallTarget = {}
  if (typeof document_id === 'string') target.document_id = document_id
  if (typeof page_id === 'string') target.page_id = page_id
  return { target, args }
}

function serverOffer(tool: ServerTool, { root, ...workplace }: Workplace): Offer {
  return {
    descriptor: describeServerTool(tool),
    description: tool.describe?.(root !== null) ?? tool.description,
    input: root === null ? omit(tool.input, ['path']) : tool.input,
    requires: tool.requires,
    answer(given, ctx) {
      const { target, args } = splitTarget(given)
      return tool.run(args, {
        target,
        send: (command, body = {}) => replyTo(workplace.sendRPC({ command, args: body })),
        file: async (path) =>
          path === undefined || root === null ? undefined : resolveSafePath(path, root),
        session: workplace.session(ctx),
        scope: workplace.scope(),
        agent: workplace.agent()
      })
    }
  }
}

function coreOffer(def: ToolDef, workplace: Workplace): Offer {
  const { name, description } = def
  const { entries } = toolInputFor(def, 'mcp')
  // A server without a root writes no file, so it does not offer the output path.
  const own = workplace.root === null && writesFiles(name) ? omit(entries, ['path']) : entries
  const input: v.ObjectEntries = { ...own, ...targetInput }
  // Whoever asks for a file may rather have a link to it.
  if (returnsFile(def)) input.delivery = fileDeliveryInput
  return {
    descriptor: describeCoreTool(def),
    description,
    input,
    answer: (given, ctx) => runCoreTool(name, given, ctx, workplace)
  }
}

/** Runs a Core tool in the app, and turns its result into what MCP clients read. */
async function runCoreTool(
  name: string,
  given: RPCJSONObject,
  ctx: ServerContext,
  { root, sendRPC, ...workplace }: Workplace
): Promise<MCPResult | InputRequiredResult> {
  const { delivery, ...rest } = given
  const { target, args: toolArgs } = splitTarget(rest)
  const args = root === null ? withoutOutputPath(name, toolArgs) : toolArgs
  const scope = workplace.scope()
  if (scope === 'selection' && toolArgs.path !== undefined) {
    throw new Error(SELECTION_SCOPE_FILE_OUTPUT_ERROR)
  }
  const stopped = await confirmCoreTool(name, workplace.session(ctx), target, args)
  if (stopped) return stopped

  const call = {
    ...target,
    name,
    args,
    agent: workplace.agent(),
    // Sent when the client holds itself to the selection, which the server may not know.
    ...(scope === 'selection' ? { scope } : {})
  }
  const reply = await replyTo(sendRPC({ command: 'tool', args: call }))
  const answer = async () => {
    const result = reply.result as RPCJSONObject | undefined
    if (result && root !== null && typeof args.path === 'string') {
      const written = await writeToolOutput({ name, result }, { path: args.path, root })
      if (written) return ok(written)
    }
    return isFileResult(result)
      ? fileResult(name, result, reply.asset, delivery === 'url' ? 'url' : 'inline')
      : ok(withFileOutputHint(name, result, root !== null), name)
  }
  return withDocument(await answer(), documentTarget(reply.target, scope))
}
