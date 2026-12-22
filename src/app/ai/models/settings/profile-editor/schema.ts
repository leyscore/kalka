import * as v from 'valibot'

import {
  requiredSetting,
  requiredSettingsURL,
  type SettingsValidationMessages
} from '@/app/settings/validation/schema'
import type { SettingsIntent } from '@/app/settings/validation/use'

export interface ModelProfileValidationContext {
  intent: SettingsIntent
  /** An API is called by Kalka; a coding agent and Pi answer for their own model and sign-in. */
  providerKind: 'api' | 'acp' | 'harness'
  /** The model is typed by hand rather than picked. */
  customModel: boolean
  supportsCustomBaseURL: boolean
  optionalAPIKey: boolean
  /** The model is the one that designs, which it cannot do without tools. */
  design: boolean
}

export interface ModelProfileValidationMessages extends SettingsValidationMessages {
  designToolsRequired: string
}

export function modelProfileSchema(
  { intent, providerKind, customModel, design, ...needs }: ModelProfileValidationContext,
  messages: ModelProfileValidationMessages
) {
  const saving = intent === 'save'
  const api = providerKind === 'api'
  const text = (required: boolean) =>
    required ? requiredSetting(messages.requiredField) : v.string()
  // A model can be saved ahead of its key, but nothing can be tested without one.
  const present = (required: boolean) =>
    v.pipe(
      v.boolean(),
      v.check((given: boolean) => given || !required, messages.requiredField)
    )

  return v.pipe(
    v.object({
      name: text(saving),
      modelID: text(api && !customModel),
      customModelID: text(api && customModel),
      baseURL: api && needs.supportsCustomBaseURL ? requiredSettingsURL(messages) : v.string(),
      credential: present(api && !saving && !needs.optionalAPIKey),
      tools: v.boolean()
    }),
    v.forward(
      v.partialCheck(
        [['tools']],
        ({ tools }) => tools || !saving || !design,
        messages.designToolsRequired
      ),
      [customModel ? 'customModelID' : 'modelID']
    )
  )
}
