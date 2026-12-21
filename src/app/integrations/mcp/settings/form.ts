import { omit } from 'es-toolkit/object'
import { attempt } from 'es-toolkit/util'
import * as v from 'valibot'
import { useForm } from 'vee-validate'
import { computed, reactive, ref, watch, type Ref } from 'vue'

import {
  createMCPConnectionDraft,
  MCP_CONNECTION_NAME_MAX_LENGTH,
  mcpConnectionSettings,
  validateMCPConnectionURL
} from '@/app/integrations/mcp'
import { isReservedMCPConnectionName } from '@/app/integrations/mcp/built-in'
import { parseCommandLine } from '@/app/integrations/mcp/command-line'
import { requiredSetting, type SettingsValidationMessages } from '@/app/settings/validation/schema'

import type { MCPConnectionDraft } from '../types'

interface ConnectionMessages {
  connectionNameInvalid: string
  serverURLHint: string
  bearerTokenRequired: string
  serverCommandHint: string
}
export type MCPConnectionField = 'name' | 'url' | 'command' | 'credential'
export type MCPConnectionFieldErrors = Partial<Record<MCPConnectionField, string>>

function isServerURL(value: string): boolean {
  const [refused] = attempt(() => validateMCPConnectionURL(value))
  return refused === null
}

/** Agents call a server's tools by its name, so no two connections may share one. */
function isFreeName(name: string, own: MCPConnectionDraft['id']): boolean {
  const wanted = name.toLowerCase()
  return (
    !isReservedMCPConnectionName(name) &&
    mcpConnectionSettings.value.connections.every(
      (other) => other.id === own || other.name.toLowerCase() !== wanted
    )
  )
}

function connectionSchema(
  own: MCPConnectionDraft['id'],
  { requiredField }: SettingsValidationMessages,
  {
    connectionNameInvalid,
    serverURLHint,
    serverCommandHint,
    bearerTokenRequired
  }: ConnectionMessages
) {
  return v.pipe(
    v.object({
      name: v.pipe(
        requiredSetting(requiredField),
        v.maxLength(MCP_CONNECTION_NAME_MAX_LENGTH, connectionNameInvalid),
        v.check((name) => isFreeName(name, own), connectionNameInvalid)
      ),
      transportType: v.picklist(['streamable-http', 'stdio']),
      url: v.string(),
      command: v.string(),
      enabled: v.boolean(),
      authenticationType: v.picklist(['none', 'bearer', 'oauth', 'env']),
      credential: v.boolean()
    }),
    v.forward(
      v.partialCheck(
        [['transportType'], ['url']],
        ({ transportType, url }) => transportType === 'stdio' || isServerURL(url),
        serverURLHint
      ),
      ['url']
    ),
    v.forward(
      v.partialCheck(
        [['transportType'], ['command']],
        ({ transportType, command }) =>
          transportType === 'streamable-http' || parseCommandLine(command) !== null,
        serverCommandHint
      ),
      ['command']
    ),
    v.forward(
      v.partialCheck(
        [['enabled'], ['authenticationType'], ['credential']],
        ({ enabled, authenticationType, credential }) =>
          credential || !enabled || authenticationType === 'none' || authenticationType === 'oauth',
        bearerTokenRequired
      ),
      ['credential']
    )
  )
}

/** The form knows whether a secret is there, never the secret itself. */
function withoutSecret(draft: MCPConnectionDraft) {
  return { ...omit(draft, ['id']), credential: false }
}

/** The fields of a connection's editor as one draft, and what is wrong with each. */
export function useMCPConnectionForm(
  messages: Readonly<Ref<SettingsValidationMessages>>,
  automation: Readonly<Ref<ConnectionMessages>>
) {
  const id = ref<MCPConnectionDraft['id']>(null)
  const form = useForm({
    initialValues: withoutSecret(createMCPConnectionDraft()),
    validationSchema: computed(() => connectionSchema(id.value, messages.value, automation.value))
  })

  function field<Name extends keyof typeof form.values>(name: Name) {
    const [value] = form.defineField(name, ({ errors }) => ({
      validateOnModelUpdate: errors.length > 0,
      validateOnChange: false,
      validateOnInput: false
    }))
    return value
  }
  const enabled = field('enabled')
  const authenticationType = field('authenticationType')
  field('credential')
  const fields = reactive({
    id,
    name: field('name'),
    transportType: field('transportType'),
    url: field('url'),
    command: field('command'),
    enabled,
    authenticationType
  })

  // Switching the connection off, or another way to sign in, can make a missing secret fine.
  watch([enabled, authenticationType], () => {
    if (form.errors.value.credential) void form.validateField('credential')
  })

  return {
    draft: computed<MCPConnectionDraft>({
      get: () => fields,
      set(next) {
        id.value = next.id
        form.resetForm({ values: withoutSecret(next) })
      }
    }),
    dirty: computed(() => form.meta.value.dirty),
    errors: form.errors,
    isSubmitting: form.isSubmitting,
    handleSubmit: form.handleSubmit,
    blur: (name: MCPConnectionField) => form.validateField(name),
    setCredentialReady: (ready: boolean) => form.resetField('credential', { value: ready })
  }
}
