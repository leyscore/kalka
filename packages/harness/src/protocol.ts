/**
 * The companion's protocol: one JSON message a line, requests on stdin and answers on stdout. A
 * request gets one `response`; a turn also streams its events under the request's id.
 */
export type JSONValue =
  | null
  | boolean
  | number
  | string
  | JSONValue[]
  | { [key: string]: JSONValue }

const ADAPTERS = ['pi'] as const
const SANDBOXES = ['just-bash'] as const

export type HarnessAdapterID = (typeof ADAPTERS)[number]
export type HarnessSandboxID = (typeof SANDBOXES)[number]

/** What a session runs on: the agent, where its tools act, and the model behind it. */
export interface HarnessSessionConfiguration {
  adapter: HarnessAdapterID
  sandbox: HarnessSandboxID
  model: string
  instructions?: string
  /** Settings only the adapter understands. */
  settings?: Record<string, JSONValue>
  mcpServers?: Record<string, Record<string, JSONValue>>
}

export interface HarnessProviderCapability {
  adapter: HarnessAdapterID
  sandboxes: readonly HarnessSandboxID[]
  structuredOutput: boolean
  /** Whether a stopped session outlives the companion, or only resumes while it runs. */
  sessionResume: 'live-process' | 'persistent'
  turnContinuation: boolean
}

interface Request<Method extends string, Params> {
  id: string
  method: Method
  params: Params
}

type ServiceRequest = Omit<
  Request<'service.capabilities' | 'service.shutdown', unknown>,
  'params'
> & { params?: Record<string, never> }

export type HarnessRequest =
  | ServiceRequest
  | Request<'session.create', { sessionId: string; configuration: HarnessSessionConfiguration }>
  | Request<'session.turn', { sessionId: string; prompt: string }>
  | Request<'session.cancel' | 'session.stop' | 'session.destroy', { sessionId: string }>

interface ToolUse {
  toolCallId: string
  toolName: string
}

export type HarnessTurnEvent =
  | { type: 'text-delta' | 'reasoning-delta'; text: string }
  | ({ type: 'tool-call'; input: JSONValue } & ToolUse)
  | ({ type: 'tool-result'; output: JSONValue } & ToolUse)
  | { type: 'finish'; finishReason: string }
  | { type: 'error'; message: string }

export type HarnessSidecarMessage =
  | { type: 'response'; id: string; result?: JSONValue; error?: string }
  | { type: 'turn.event'; id: string; event: HarnessTurnEvent }

export const MAX_PROTOCOL_LINE_BYTES = 2 ** 20
export const MAX_PROMPT_LENGTH = 2 ** 18

type Fields = Partial<Record<string, unknown>>

function readFields(value: unknown, complaint: string): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(complaint)
  return { ...value }
}

function readText(fields: Fields, key: string): string {
  const text = fields[key]
  if (typeof text === 'string' && text !== '') return text
  throw new Error(`Expected non-empty string at ${key}`)
}

function readChoice<Choice extends string>(
  value: unknown,
  choices: readonly Choice[],
  kind: string
): Choice {
  const choice = choices.find((candidate) => candidate === value)
  if (choice === undefined) throw new Error(`Unknown Harness ${kind}`)
  return choice
}

/** Lines arrive as JSON, so what is inside an object needs no look. */
function readObject(fields: Fields, key: string): Fields | undefined {
  return fields[key] === undefined
    ? undefined
    : readFields(fields[key], `Expected object at ${key}`)
}

function readConfiguration(value: unknown): HarnessSessionConfiguration {
  const fields = readFields(value, 'Expected Harness session configuration')
  const adapter = readChoice(fields.adapter, ADAPTERS, 'adapter')
  const sandbox = readChoice(fields.sandbox, SANDBOXES, 'sandbox')
  const mcpServers = readObject(fields, 'mcpServers')
  const settings = readObject(fields, 'settings')
  return {
    adapter,
    sandbox,
    model: readText(fields, 'model'),
    ...(settings && { settings: settings as Record<string, JSONValue> }),
    ...(mcpServers && {
      mcpServers: mcpServers as Record<string, Record<string, JSONValue>>
    }),
    ...(typeof fields.instructions === 'string' && { instructions: fields.instructions })
  }
}

/** Reads a request line, and throws what is wrong with it in words the host can show. */
export function parseHarnessRequest(line: string): HarnessRequest {
  if (Buffer.byteLength(line) > MAX_PROTOCOL_LINE_BYTES)
    throw new Error('Harness request exceeds the protocol size limit')
  const request = readFields(JSON.parse(line), 'Expected a request object')
  const id = readText(request, 'id')
  const method = readText(request, 'method')
  const readParams = () => readFields(request.params, 'Expected request params')

  switch (method) {
    case 'service.capabilities':
    case 'service.shutdown':
      return { id, method, params: {} }
    case 'session.create': {
      const params = readParams()
      const sessionId = readText(params, 'sessionId')
      const configuration = readConfiguration(params.configuration)
      return { id, method, params: { sessionId, configuration } }
    }
    case 'session.turn': {
      const params = readParams()
      const sessionId = readText(params, 'sessionId')
      const prompt = readText(params, 'prompt')
      if (prompt.length > MAX_PROMPT_LENGTH)
        throw new Error('Harness prompt exceeds the size limit')
      return { id, method, params: { sessionId, prompt } }
    }
    case 'session.cancel':
    case 'session.stop':
    case 'session.destroy':
      return { id, method, params: { sessionId: readText(readParams(), 'sessionId') } }
    default:
      throw new Error(`Unknown harness method: ${method}`)
  }
}
