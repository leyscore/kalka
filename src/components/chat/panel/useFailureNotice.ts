import type { Chat } from '@ai-sdk/vue'
import type { ChatStatus, UIMessage } from 'ai'
import { computed, watch, type Ref } from 'vue'

import { ACP_AGENTS } from '@kalka/core/constants'
import { useAIMessages } from '@kalka/vue'

import { needsReconnect, type AIChatFailureReason } from '@/app/ai/chat/failure'
import { chatReconnectRoute, useChatReconnect } from '@/app/ai/chat/reconnect'
import { useAIChat } from '@/app/ai/chat/use'
import { designModelProfile } from '@/app/ai/models'
import { modelProviderName } from '@/app/ai/models/provider-name'
import { openModelProfileSettings } from '@/app/ai/models/settings/request'
import { openSettings } from '@/app/settings/open'
import { toast, type ToastAction } from '@/app/shell/ui'

interface FailureNoticeOptions {
  chat: Readonly<Ref<Chat<UIMessage> | null>>
  /** The status of the conversation on screen. */
  status: Readonly<Ref<ChatStatus>>
  regenerate: () => Promise<void>
}

/**
 * Tells why a reply failed, with the way on from there: asking again, the settings, or signing in
 * again, since asking again cannot fix a sign-in that expired.
 */
export function useFailureNotice({ chat, regenerate, status }: FailureNoticeOptions) {
  const t = useAIMessages()
  const { chatFailure, clearChatFailure, markTransportDirty, providerID } = useAIChat()
  const signInExpired = computed(() => needsReconnect(chatFailure.value))
  const reconnection = useChatReconnect({
    markTransportDirty,
    clearFailure: clearChatFailure,
    failureNeedsReconnect: () => signInExpired.value,
    providerID: () => providerID.value,
    openSettings() {
      const model = designModelProfile.value
      if (model) openModelProfileSettings(model.id, 'reconnect')
      else openSettings('ai')
    }
  })

  function expiredSignIn(): string {
    const route = chatReconnectRoute(providerID.value)
    const agent = ACP_AGENTS.find(({ id }) => providerID.value === `acp:${id}`)
    if (route === 'agent' && agent) return t.value.chatAgentSignInExpired({ agent: agent.name })
    return route === 'sign-in'
      ? t.value.chatOpenRouterSignInExpired
      : t.value.chatAuthenticationFailed
  }
  function explain(reason: AIChatFailureReason): string {
    const reasons: Record<AIChatFailureReason, string> = {
      'agent-exited': t.value.chatAgentExited({ agent: modelProviderName(providerID.value) }),
      authentication: expiredSignIn(),
      forbidden: t.value.chatForbidden,
      'insufficient-credit': t.value.chatInsufficientCredit,
      'model-not-found': t.value.chatModelNotFound,
      network: t.value.chatNetworkFailed,
      'output-limit': t.value.chatOutputLimit,
      'rate-limit': t.value.chatRateLimited,
      'request-failed': t.value.chatRequestFailed
    }
    return reasons[reason]
  }

  let shownToast: number | null = null
  function dismissToast() {
    if (shownToast !== null) toast.remove(shownToast)
    shownToast = null
  }
  function reconnect() {
    dismissToast()
    void reconnection.reconnect()
  }

  function wayOn(reason: AIChatFailureReason): ToastAction {
    if (signInExpired.value) return { label: t.value.reconnect, run: reconnect }
    if (reason === 'model-not-found') {
      return { label: t.value.openProviderSettingsAction, run: () => openSettings('ai') }
    }
    // The notice outlives a switch to another document, whose own chat it must leave alone.
    const lastId = () => chat.value?.messages.at(-1)?.id
    const unanswered = lastId()
    return {
      label: t.value.retryRequest,
      run() {
        if (unanswered && lastId() === unanswered) void regenerate()
      }
    }
  }
  watch(
    () => chatFailure.value?.reason,
    (reason) => {
      dismissToast()
      if (reason) shownToast = toast.error(explain(reason), wayOn(reason))
    }
  )
  // Any new request answers the offer to send the last one again.
  watch(status, (now) => {
    if (now === 'submitted' || now === 'streaming') reconnection.dismiss()
  })

  return {
    signInExpired,
    reconnecting: reconnection.busy,
    offer: reconnection.notice,
    reconnect,
    dismiss: reconnection.dismiss,
    async resend() {
      reconnection.dismiss()
      await regenerate()
    }
  }
}
