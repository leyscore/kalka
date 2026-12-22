import { request } from 'node:http'

/** Where the server listens. */
export type ServerAddress = { socketPath: string } | { port: number }

export interface ServerRoute {
  address: ServerAddress
  token: string | null
}

interface ServerRequest {
  method: 'GET' | 'POST'
  path: string
  body?: Record<string, unknown>
  /** How long the server may stay silent before the request fails. */
  silenceMs: number
  signal?: AbortSignal
}

export interface ServerAnswer {
  status: number
  /** Parsed when it is JSON, plain text otherwise. */
  data: unknown
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/** Asks the server over its socket or its port. `fetch` cannot do that: it opens no sockets. */
export function askServer(
  { address, token }: ServerRoute,
  { method, path, body, silenceMs, signal }: ServerRequest
): Promise<ServerAnswer> {
  const place = 'port' in address ? { ...address, hostname: '127.0.0.1' } : address
  const headers: Record<string, string> = {}
  if (body) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  return new Promise((resolve, reject) => {
    const asked = request({ ...place, method, path, headers, signal }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => chunks.push(chunk))
      response.on('error', reject)
      response.on('end', () => {
        const data = parsed(Buffer.concat(chunks).toString('utf8'))
        resolve({ status: response.statusCode ?? 200, data })
      })
    })
    asked.on('error', reject)
    asked.setTimeout(silenceMs, () => asked.destroy(new Error('Socket timeout')))
    asked.end(body && JSON.stringify(body))
  })
}
