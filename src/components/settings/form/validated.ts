import type { Ref } from 'vue'

import type { SettingsIntent } from '@/app/settings/validation/use'

/** Acts once the editor's fields are right, and otherwise takes the person to the first wrong one. */
export function useValidated(
  form: Readonly<Ref<{ focusInvalid: () => Promise<void> } | null>>,
  busy: Readonly<Ref<boolean>>,
  validate: (intent: SettingsIntent) => Promise<boolean>
) {
  return async (intent: SettingsIntent, act: () => Promise<void>): Promise<void> => {
    if (busy.value) return
    if (await validate(intent)) await act()
    else await form.value?.focusInvalid()
  }
}
