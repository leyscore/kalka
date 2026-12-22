import { request as httpRequest, type RequestOptions } from 'node:http'
import { text } from 'node:stream/consumers'

import * as v from 'valibot'

import { readDiscoveryFile, type DiscoveryInfo } from '@kalka/mcp/discovery'
import { platformHasUnixSockets } from '@kalka/mcp/transport'

import type { AppTarget } from '#cli/app/target'

const ANSWER_TIMEOUT_MS = 30_000

const Answer = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    ok: v.optional(v.boolean()),
    result: v.optional(v.unknown()),
    target: v.optional(v.custom<AppTarget>((value) => typeof value === 'object')),
    error: v.optional(v.string())
  })
)

/** What a command returned, and the document it ran on when it needed one. */
export interface RPCResponse<T> {
  result: T
  target?: AppTarget
}

/** The app refused our token, which changes each time the app starts. */
class StaleTokenError extends Error {
  constructor() {
    super('Unauthorized: the auth token in the MCP discovery file may be stale')
    this.name = 'StaleTokenError'
  }
}

/** Where the app said it listens, kept until it stops answering there. */
let app: DiscoveryInfo | null = null

async function findApp(): Promise<DiscoveryInfo> {
  app ??= await readDiscoveryFile()
  if (app) return app
  throw new Error(
    'Could not read MCP discovery file.\nIs the app running? Start it with: bun run dev:desktop'
  )
}

const NOBODY_LISTENS = ['ECONNREFUSED', 'ENOENT', 'FailedToOpenSocket']

function nobodyListens(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const code = 'code' in error ? String(error.code) : ''
  return NOBODY_LISTENS.some((reason) => code === reason || error.message.includes(reason))
}

function post(
  address: RequestOptions,
  token: string | null,
  body: string
): Promise<{ status: number; body: string }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  let timer: ReturnType<typeof setTimeout> | undefined
  const answer = new Promise<{ status: number; body: string }>((resolve, reject) => {
    const request = httpRequest(
      { ...address, path: '/rpc', method: 'POST', headers },
      (response) => {
        const status = response.statusCode ?? 500
        resolve(text(response).then((content) => ({ status, body: content })))
      }
    )
    request.on('error', reject)
    timer = setTimeout(() => {
      const error = new Error(`RPC request timed out after ${ANSWER_TIMEOUT_MS / 1000}s`)
      reject(error)
      request.destroy(error)
    }, ANSWER_TIMEOUT_MS)
    request.end(body)
  })
  return answer.finally(() => clearTimeout(timer))
}

async function call<T>(
  address: RequestOptions,
  token: string | null,
  body: string
): Promise<RPCResponse<T>> {
  const response = await post(address, token, body)
  if (response.status === 401) throw new StaleTokenError()

  const parsed = v.safeParse(Answer, response.body)
  const answer = parsed.success ? parsed.output : {}
  if (response.status >= 400) {
    throw new Error(answer.error ?? `RPC failed: HTTP ${response.status}`)
  }
  if (answer.ok === false) throw new Error(answer.error ?? 'RPC failed')
  const result = answer.result as T
  return answer.target ? { result, target: answer.target } : { result }
}

/** Calls the app through its socket, or over TCP when nobody listens on the socket. */
async function callApp<T>(body: string): Promise<RPCResponse<T>> {
  const { socketPath, httpPort, authToken } = await findApp()
  const overTCP = () => call<T>({ hostname: '127.0.0.1', port: httpPort }, authToken, body)
  if (!socketPath || !platformHasUnixSockets()) return overTCP()
  try {
    return await call<T>({ socketPath }, authToken, body)
  } catch (error) {
    if (httpPort > 0 && nobodyListens(error)) return overTCP()
    throw error
  }
}

/** Runs a command in the app, and tells which document it ran on. */
export async function rpcResponse<T = unknown>(
  command: string,
  args: unknown = {}
): Promise<RPCResponse<T>> {
  const body = JSON.stringify({ command, args })
  try {
    return await callApp<T>(body)
  } catch (error) {
    if (!(error instanceof StaleTokenError) && !nobodyListens(error)) throw error
    // The app may have restarted: read again where it listens, and try once more.
    app = null
    return callApp<T>(body)
  }
}

/** Runs a command in the app. */
export async function rpc<T = unknown>(command: string, args: unknown = {}): Promise<T> {
  return (await rpcResponse<T>(command, args)).result
}
