import * as v from 'valibot'

import { serverRequest } from './api'

/**
 * A server file's client link (`server/src/client-link.ts`): a prototype anyone opens in a
 * browser without an account, and comments on. Turning it on, or updating it, sends the
 * prototype as it is now; turning it off makes its address stop working.
 */
export const clientLinkSchema = v.object({
  enabled: v.boolean(),
  url: v.nullable(v.string()),
  /** When the prototype was last sent. */
  updatedAt: v.nullable(v.number()),
  /** Comments clients wrote on it since it was turned on. */
  comments: v.number()
})
export type ClientLinkStatus = v.InferOutput<typeof clientLinkSchema>

export const CLIENT_LINK_OFF: ClientLinkStatus = {
  enabled: false,
  url: null,
  updatedAt: null,
  comments: 0
}

/** The most a prototype may weigh, as the server accepts. */
export const MAX_CLIENT_PROTOTYPE_BYTES = 24 * 1024 * 1024

export const clientLinkAPI = {
  status: (base: string, token: string, id: string) =>
    serverRequest(base, `/api/documents/${id}/client`, { token, schema: clientLinkSchema }),
  /** Sends the prototype, as JSON text, and turns the link on if it was off. */
  publish: (base: string, token: string, id: string, prototype: string) =>
    serverRequest(base, `/api/documents/${id}/client`, {
      method: 'PUT',
      token,
      raw: new Blob([prototype], { type: 'application/json' }),
      schema: clientLinkSchema
    }),
  close: (base: string, token: string, id: string) =>
    serverRequest(base, `/api/documents/${id}/client`, {
      method: 'DELETE',
      token,
      schema: clientLinkSchema
    })
}
