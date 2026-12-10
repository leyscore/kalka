import { useLocalStorage } from '@vueuse/core'
import * as v from 'valibot'

import { abortable, SignInAbortedError } from '@/app/ai/providers/abort'
import { call } from '@/app/platform/tauri/bridge'
import { openExternalLink } from '@/app/shell/ui'
import { isTauri } from '@/app/tauri/env'
import { tauriFetch } from '@/app/tauri/http'

import {
  ChatGPTCallbackSchema,
  chatGPTAuthorizationURL,
  createChatGPTFlow,
  createChatGPTHostID,
  exchangeChatGPTCode,
  parseChatGPTCallback,
  type ChatGPTSession
} from './oauth'

/** The name ChatGPT shows for this app when the person approves it. */
const CHATGPT_APP_NAME = 'Kalka'
const TOKEN_REQUEST_TIMEOUT_MS = 30_000

export type ChatGPTSignInFailure = 'cancelled' | 'expired' | 'failed'
export type ChatGPTSignInResult =
  | { ok: true; session: ChatGPTSession }
  | { ok: false; reason: ChatGPTSignInFailure }

export interface ChatGPTSignIn {
  /** Opens the ChatGPT sign-in page again for the same attempt. */
  reopen: () => void
  result: Promise<ChatGPTSignInResult>
}

/** Token requests leave from the main process, which CORS does not limit. */
export const chatGPTFetch: typeof fetch = (input, init) =>
  isTauri() ? tauriFetch(input, init, undefined, TOKEN_REQUEST_TIMEOUT_MS) : fetch(input, init)

/**
 * What OpenAI ties this installation's registration to: a name for the machine, made once, and
 * the client id it last issued. Neither is a secret.
 */
function registration() {
  return useLocalStorage('kalka:chatgpt-registration', { hostID: '', clientId: '' })
}

/**
 * Signs in to ChatGPT in the system browser, which returns to a loopback address the desktop
 * shell listens on. The session it returns spends the person's ChatGPT plan.
 */
export function signInWithChatGPT({ signal }: { signal: AbortSignal }): ChatGPTSignIn {
  let authorizationURL = ''
  const reopen = () => {
    if (authorizationURL) void openExternalLink(authorizationURL)
  }
  const run = async (): Promise<ChatGPTSignInResult> => {
    // OpenAI's redirect goes to a loopback address, which only the desktop shell listens on.
    if (!isTauri()) return { ok: false, reason: 'failed' }
    const saved = registration()
    if (!saved.value.hostID) saved.value = { ...saved.value, hostID: createChatGPTHostID() }
    const [flow, loopback] = await Promise.all([
      createChatGPTFlow(),
      call<{ id: string; port: number }>('oauth.loopbackStart')
    ])
    const cancel = () => void call('oauth.loopbackCancel', loopback.id).catch(() => undefined)
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const redirectURL = `http://127.0.0.1:${loopback.port}/callback`
      authorizationURL = chatGPTAuthorizationURL({
        redirectURL,
        flow,
        hostID: saved.value.hostID,
        appName: CHATGPT_APP_NAME
      })
      await openExternalLink(authorizationURL)
      const received = await abortable(call('oauth.loopbackWait', loopback.id), signal)
      const callback = v.safeParse(ChatGPTCallbackSchema, received)
      if (!callback.success) return { ok: false, reason: 'failed' }
      const parsed = parseChatGPTCallback(callback.output, flow, saved.value.clientId || undefined)
      if (!parsed.ok) return parsed
      const session = await abortable(
        exchangeChatGPTCode(
          { code: parsed.code, clientId: parsed.clientId, redirectURL, flow },
          chatGPTFetch
        ),
        signal
      )
      saved.value = { ...saved.value, clientId: session.clientId }
      return { ok: true, session }
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  }
  const result = run().catch((error: unknown): ChatGPTSignInResult => ({
    ok: false,
    reason: error instanceof SignInAbortedError ? 'cancelled' : 'failed'
  }))
  return { reopen, result }
}
