import { appCredentialServices } from '@/app/settings/credentials/app'
import type { CredentialRef } from '@/app/settings/credentials/types'

import {
  ChatGPTTokenError,
  chatGPTSessionExpired,
  parseChatGPTSession,
  refreshChatGPTSession,
  revokeChatGPTSession,
  serializeChatGPTSession,
  type ChatGPTSession
} from './oauth'
import { chatGPTFetch } from './sign-in'

/** One renewal at a time for each stored session: a refresh token works only once. */
const renewals = new Map<string, Promise<ChatGPTSession>>()

function key(reference: CredentialRef): string {
  return `${reference.integrationId}/${reference.profileId}/${reference.field}`
}

async function renew(reference: CredentialRef, session: ChatGPTSession): Promise<ChatGPTSession> {
  const renewed = await refreshChatGPTSession(session, chatGPTFetch)
  // Saved before it is used: the old refresh token no longer works.
  await appCredentialServices.manager.set(reference, serializeChatGPTSession(renewed))
  return renewed
}

/**
 * The access token of the ChatGPT session stored under `reference`, renewed when it is about to
 * expire. Fails like a rejected key when the person has to sign in again.
 */
export async function chatGPTAccessToken(reference: CredentialRef): Promise<string> {
  const stored = await appCredentialServices.resolver.resolve(reference)
  const session = stored ? parseChatGPTSession(stored) : null
  if (!session) throw new ChatGPTTokenError(401, 'signed_out', true)
  if (!chatGPTSessionExpired(session)) return session.accessToken
  const id = key(reference)
  let renewal = renewals.get(id)
  if (!renewal) {
    renewal = renew(reference, session).finally(() => renewals.delete(id))
    renewals.set(id, renewal)
  }
  return (await renewal).accessToken
}

/** Ends a stored credential's ChatGPT session at OpenAI, when it holds one. */
export async function revokeStoredChatGPTSession(credential: string | null): Promise<void> {
  const session = credential ? parseChatGPTSession(credential) : null
  if (session) await revokeChatGPTSession(session, chatGPTFetch).catch(() => undefined)
}
