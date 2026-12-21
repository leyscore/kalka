import type { GenericSchema } from 'valibot'
import { useForm } from 'vee-validate'
import { computed, ref, watch, type Ref } from 'vue'

type Values = Record<string, string | boolean>

/** What the form is checked for: a test needs a key where saving can wait for one. */
export type SettingsIntent = 'save' | 'test'

/**
 * Checks an editor's fields. It sees whether a secret is there, never the secret itself, and
 * saving stays with the editor. A field complains once left, then clears as it is fixed.
 */
export function useSettingsValidation(
  values: Readonly<Ref<Values>>,
  schemaFor: (intent: SettingsIntent) => GenericSchema
) {
  const intent = ref<SettingsIntent>('save')
  const form = useForm<Values>({
    initialValues: { ...values.value },
    validationSchema: computed(() => schemaFor(intent.value))
  })
  const known = new Set<string>()

  /** A storage provider can bring fields of its own after the form exists. */
  function learnFields(): void {
    for (const name in values.value) {
      if (known.has(name)) continue
      known.add(name)
      form.defineField(name, ({ errors }) => ({
        validateOnModelUpdate: errors.length > 0,
        validateOnChange: false,
        validateOnInput: false
      }))
    }
  }
  learnFields()

  watch(
    values,
    (now, before) => {
      learnFields()
      form.setValues({ ...now }, false)
      const changed = Object.keys(now).some((name) => now[name] !== before[name])
      // One field can be what is wrong with another, so each one in error is checked again.
      if (!changed) return
      for (const name of Object.keys(form.errors.value)) void form.validateField(name)
    },
    { deep: true, flush: 'sync' }
  )

  return {
    errors: form.errors,
    blur: (name: string) => form.validateField(name),
    reset: () => form.resetForm({ values: { ...values.value } }, { force: true }),
    async validate(purpose: SettingsIntent): Promise<boolean> {
      intent.value = purpose
      const { valid } = await form.validate()
      return valid
    }
  }
}
