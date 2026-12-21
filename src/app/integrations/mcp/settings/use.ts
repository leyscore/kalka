import { tryOnScopeDispose } from '@vueuse/core'
import { computed, ref, watch, type Ref } from 'vue'

import {
  createMCPConnectionDraft,
  mcpConnectionCredentialStatus,
  mcpConnectionSettings,
  removeMCPConnection,
  saveMCPConnectionDraft,
  setMCPConnectionCredential,
  type MCPConnectionDraft
} from '@/app/integrations/mcp'
import type { CredentialStatus } from '@/app/settings/credentials/types'
import { failureText } from '@/app/settings/failure'
import { useLatest } from '@/app/settings/latest'
import type { SettingsSaveResult } from '@/app/settings/save-result'

import { parseEnvironment } from '../environment'
import { enqueueMCPConnectionMutation } from '../mutations'
import type { MCPAuthenticationType, MCPConnectionID } from '../types'

/** What a connection's form can hold for the server: a bearer token, or an environment. */
type FormSecret = Extract<MCPAuthenticationType, 'bearer' | 'env'>

function formSecretOf(type: MCPAuthenticationType): FormSecret | null {
  return type === 'bearer' || type === 'env' ? type : null
}

const appServices = {
  status: mcpConnectionCredentialStatus,
  save: saveMCPConnectionDraft,
  setCredential: setMCPConnectionCredential,
  remove: removeMCPConnection
}

/**
 * Edits one connection to an MCP server. What is typed stays a draft until Save, and opening
 * another connection leaves behind whatever the last one was still waiting for.
 */
export function useMCPConnectionSettings(
  draft: Ref<MCPConnectionDraft>,
  tokenDraft: Ref<string>,
  automation: Readonly<Ref<{ bearerTokenRequired: string; environmentInvalid?: string }>>,
  services = appServices
) {
  const request = useLatest()
  const running = ref(0)
  const busy = computed(() => running.value > 0)
  const tokenStatus = ref<CredentialStatus>('missing')
  const credentialCleared = ref(false)
  const error = ref('')
  const saveResult = ref<SettingsSaveResult | null>(null)

  tryOnScopeDispose(() => {
    tokenDraft.value = ''
  })

  const savedConnection = computed(() =>
    mcpConnectionSettings.value.connections.find(({ id }) => id === draft.value.id)
  )

  async function whileBusy<T>(work: () => Promise<T>): Promise<T> {
    running.value++
    try {
      return await work()
    } finally {
      running.value--
    }
  }

  function forgetSecret(): void {
    tokenDraft.value = ''
    tokenStatus.value = 'missing'
  }

  function open(next: MCPConnectionDraft): void {
    draft.value = next
    forgetSecret()
    credentialCleared.value = false
    error.value = ''
    saveResult.value = null
  }

  /** Opens a new connection, blank or filled in from a suggestion. */
  function startAdd(suggested = createMCPConnectionDraft()): void {
    request.supersede()
    open(suggested)
  }

  /** False when the connection is gone, or when another was opened in the meantime. */
  async function startEdit(id: string): Promise<boolean> {
    const connection = mcpConnectionSettings.value.connections.find((item) => item.id === id)
    if (!connection) return false
    const wanted = request.begin()
    open(createMCPConnectionDraft(connection))
    return whileBusy(async () => {
      const secret = formSecretOf(connection.authentication.type) ?? 'bearer'
      try {
        const status = await services.status(connection.id, secret)
        if (wanted()) tokenStatus.value = status
      } catch (cause) {
        if (wanted()) error.value = failureText(cause)
      }
      return wanted()
    })
  }

  /** Settles the secret the connection signs in with, its own kind only. */
  async function writeSecret(
    id: MCPConnectionID,
    secret: FormSecret | null,
    typed: string,
    change: { cleared: boolean; needed: boolean }
  ): Promise<void> {
    if (!secret) {
      // An OAuth sign-in has a credential of its own; nothing from the form may outlive it here.
      await services.setCredential(id, '', 'bearer')
      await services.setCredential(id, '', 'env')
      return
    }
    if (typed.trim()) return services.setCredential(id, typed, secret)
    if (change.cleared) return services.setCredential(id, '', secret)
    // Another editor may have cleared it since this one looked.
    if (change.needed && (await services.status(id, secret)) !== 'configured') {
      throw new Error(automation.value.bearerTokenRequired)
    }
  }

  function checkSecret(secret: FormSecret | null, typed: string, needed: boolean): void {
    if (!secret) return
    if (secret === 'env' && typed.trim() && !parseEnvironment(typed).ok) {
      throw new Error(automation.value.environmentInvalid ?? 'Each line must be KEY=value')
    }
    if (needed && !typed.trim() && tokenStatus.value !== 'configured') {
      throw new Error(automation.value.bearerTokenRequired)
    }
  }

  function save(): Promise<SettingsSaveResult> {
    const wanted = request.begin()
    const id = (draft.value.id ??= `mcp-${crypto.randomUUID()}`)
    const target = { ...draft.value, id }
    const typed = tokenDraft.value
    const cleared = credentialCleared.value
    const secret = formSecretOf(target.authenticationType)
    let unfinished: SettingsSaveResult = 'failed'
    error.value = ''
    saveResult.value = null

    return whileBusy(async () => {
      try {
        checkSecret(secret, typed, target.enabled)
        await enqueueMCPConnectionMutation(id, async () => {
          // Kept switched off until its secret is in place, so it never runs without one.
          const connection = services.save({ ...target, enabled: false })
          unfinished = 'partial'
          await writeSecret(connection.id, secret, typed, { cleared, needed: target.enabled })
          services.save({ ...target, id: connection.id })
        })
        if (!wanted()) return 'partial'
        if (tokenDraft.value === typed) tokenDraft.value = ''
        saveResult.value = 'saved'
        return 'saved'
      } catch (cause) {
        if (wanted()) {
          error.value = failureText(cause)
          saveResult.value = unfinished
        }
        return unfinished
      }
    })
  }

  /** The saved secret goes with Save; without one the connection cannot stay on. */
  function clearCredential(): void {
    if (busy.value) return
    forgetSecret()
    credentialCleared.value = true
    draft.value.enabled = false
    error.value = ''
  }

  async function remove(): Promise<boolean> {
    const { id } = draft.value
    saveResult.value = null
    if (!id) return false
    const wanted = request.begin()
    error.value = ''
    return whileBusy(async () => {
      try {
        await enqueueMCPConnectionMutation(id, () => services.remove(id))
        return wanted()
      } catch (cause) {
        if (wanted()) error.value = failureText(cause)
        return false
      }
    })
  }

  // Each kind of sign-in has a secret of its own, so switching kinds looks for that one. Opening
  // another connection has already looked.
  watch(
    () => ({ id: draft.value.id, type: draft.value.authenticationType }),
    async ({ id, type }, before) => {
      if (id !== before.id || type === before.type) return
      forgetSecret()
      const secret = formSecretOf(type)
      if (!id || !secret) return
      const wanted = request.follow()
      const status = await services.status(id, secret).catch(() => 'missing' as const)
      if (wanted() && draft.value.authenticationType === type) tokenStatus.value = status
    }
  )

  return {
    draft,
    savedConnection,
    tokenStatus,
    credentialCleared,
    busy,
    error,
    saveResult,
    startAdd,
    startEdit,
    cancel: () => startAdd(),
    save,
    clearCredential,
    remove
  }
}
