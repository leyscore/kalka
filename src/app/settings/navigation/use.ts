import { computed, inject, provide, shallowRef, watch, type InjectionKey, type Ref } from 'vue'

interface SettingsForm {
  /** Holds changes that leaving would lose. */
  dirty: Readonly<Ref<boolean>>
  /** Is saving, during which nobody leaves. */
  busy: Readonly<Ref<boolean>>
  cancel: () => void
}

/** Lets one editor at a time hold back whatever would take the person away from it. */
export function createSettingsNavigation() {
  const open = shallowRef<SettingsForm | null>(null)
  /** Where the person was going when the question about their changes came up. */
  const held = shallowRef<{ form: SettingsForm; go: () => void } | null>(null)

  function close(form: SettingsForm | null, go: () => void): void {
    held.value = null
    open.value = null
    form?.cancel()
    go()
  }

  return {
    editing: computed(() => open.value !== null),
    confirming: computed(() => held.value !== null),
    /** Puts an editor in charge. The function returned takes it out again. */
    register(form: SettingsForm): () => void {
      open.value = form
      return () => {
        if (held.value?.form === form) held.value = null
        if (open.value === form) open.value = null
      }
    },
    /** Goes somewhere, now or once the person agrees to lose their changes. */
    request(go: () => void): void {
      const form = open.value
      if (form?.busy.value) return
      if (form?.dirty.value) held.value = { form, go }
      else close(form, go)
    },
    keepEditing(): void {
      held.value = null
    },
    discard(): void {
      if (!held.value) return
      const { form, go } = held.value
      if (form === open.value && !form.busy.value) close(form, go)
    }
  }
}

const NAVIGATION: InjectionKey<ReturnType<typeof createSettingsNavigation>> =
  Symbol('settings-navigation')

export function provideSettingsNavigation() {
  const navigation = createSettingsNavigation()
  provide(NAVIGATION, navigation)
  return navigation
}

/** Holds people back from this editor's unsaved changes, all the time or only `when` it is open. */
export function useSettingsFormGuard(form: SettingsForm, when?: Readonly<Ref<boolean>>): void {
  const navigation = inject(NAVIGATION, null)
  if (!navigation) return
  watch(
    () => !when || when.value,
    (guarding, _, onCleanup) => {
      if (guarding) onCleanup(navigation.register(form))
    },
    // A click that opens the editor and leaves at once must already find it guarded.
    { flush: 'sync', immediate: true }
  )
}
