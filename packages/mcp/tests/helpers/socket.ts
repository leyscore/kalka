import { on, once } from 'node:events'

import * as v from 'valibot'
import { WebSocket } from 'ws'

/** How the server greets a socket, and how an app announces itself: with the token in use. */
export const RegisterMessage = v.object({
  type: v.string(),
  token: v.optional(v.nullable(v.string()))
})

/** What an app answered to a request that the server passed on. */
export const ResponseMessage = v.object({
  type: v.string(),
  id: v.string(),
  ok: v.optional(v.boolean()),
  result: v.optional(v.looseObject({ name: v.optional(v.string()) })),
  error: v.optional(v.string())
})

const AnyMessage = v.pipe(v.string(), v.parseJson(), v.looseObject({ type: v.string() }))

/** Connects, and shows `token` as a stdio bridge does: this does not make it the app. */
export async function openSocket(url: string, token?: string | null): Promise<WebSocket> {
  const socket = new WebSocket(url)
  await once(socket, 'open')
  if (token) socket.send(JSON.stringify({ type: 'auth', token }))
  return socket
}

/** The next message, passing over those of type `skip`. */
export async function nextMessage<T>(
  socket: WebSocket,
  schema: v.GenericSchema<unknown, T>,
  { within = 1_000, skip }: { within?: number; skip?: string } = {}
): Promise<T> {
  // An iterator, so that messages which arrive together are not lost between two waits.
  for await (const [data] of on(socket, 'message', { signal: AbortSignal.timeout(within) })) {
    const message = v.parse(AnyMessage, String(data))
    if (message.type !== skip) return v.parse(schema, message)
  }
  throw new Error('The socket sends no more messages')
}
