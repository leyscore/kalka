import { request } from 'node:http'
import { dirname, join } from 'node:path'
import { json } from 'node:stream/consumers'

import * as v from 'valibot'

import type { ToolDescriptor } from '../../src/tool'

const Descriptor = v.looseObject({ name: v.string(), enabled: v.boolean() })

/** What a server says about itself on /health. */
export const HealthResponseSchema = v.object({
  status: v.string(),
  version: v.string(),
  authRequired: v.boolean(),
  tools: v.optional(v.array(v.custom<ToolDescriptor>((value) => v.is(Descriptor, value)))),
  discoveryPath: v.optional(v.string())
})

export type HealthResponse = v.InferOutput<typeof HealthResponseSchema>

interface Call {
  method?: string
  headers?: Record<string, string>
  /** Sent as JSON. */
  body?: object
}

/**
 * A request as a hostile page or a local program could send it: `fetch` will neither set `Host`
 * and `Origin` nor speak over a Unix socket. `address` is a port of this machine or a socket path.
 */
export async function rawRequest(
  address: number | string,
  path: string,
  { method = 'GET', headers = {}, body }: Call = {}
): Promise<{ status: number; data: unknown }> {
  const answer = Promise.withResolvers<{ status: number; data: unknown }>()
  const outgoing = request(
    {
      ...(typeof address === 'string'
        ? { socketPath: address }
        : { hostname: '127.0.0.1', port: address }),
      path,
      method,
      headers: body ? { 'content-type': 'application/json', ...headers } : headers,
      signal: AbortSignal.timeout(5_000)
    },
    (incoming) => {
      const status = incoming.statusCode ?? 0
      answer.resolve(json(incoming).then((data) => ({ status, data })))
    }
  )
  outgoing.on('error', answer.reject)
  outgoing.end(body && JSON.stringify(body))
  return answer.promise
}

let socketsHandedOut = 0

/**
 * A socket path for one test server, beside the one that the test preload set aside for this run
 * and so never the one that a running Kalka holds. `null` on Windows, which has a port only.
 */
export function testSocketPath(): string | null {
  if (process.platform === 'win32') return null
  const preset = process.env.KALKA_MCP_SOCKET
  if (!preset)
    throw new Error('Run the tests from the repository root, whose preload isolates them')
  return join(dirname(preset), `s${++socketsHandedOut}.sock`)
}
