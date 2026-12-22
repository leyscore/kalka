import { watchDebounced } from '@vueuse/core'
import { computed, watch, type Ref } from 'vue'

import { useEditorStore } from '@/app/editor/active-store'
import type { createCommandPreview } from '@/app/editor/vector/preview'

/** How long typing rests before the canvas draws what it asks for. */
const PREVIEW_DELAY_MS = 120

interface CommandDialog<Options> {
  isOpen: Ref<boolean>
  preview: ReturnType<typeof createCommandPreview<Options>>
  /** What the dialog's fields ask for now. */
  options: () => Options
  /** Whether that does anything. */
  isValid: (options: Options) => boolean
  /** Puts the fields back to what the dialog opens with. */
  reset: () => void
}

/**
 * A dialog whose command the canvas draws while its fields change, as in Figma. Applying keeps
 * what is drawn; closing the dialog any other way takes it back.
 */
export function useCommandDialog<Options>(dialog: CommandDialog<Options>) {
  const store = useEditorStore()
  const { isOpen, preview } = dialog
  const options = computed(dialog.options)
  const canApply = computed(() => dialog.isValid(options.value))
  let isApplied = false

  watch(isOpen, (opened) => {
    if (opened) {
      isApplied = false
      dialog.reset()
      void preview.preview(store, options.value)
    } else if (!isApplied) void preview.cancel(store)
  })
  watchDebounced(
    options,
    (next) => {
      if (isOpen.value) void preview.preview(store, next)
    },
    { debounce: PREVIEW_DELAY_MS }
  )

  async function apply() {
    if (!canApply.value) return
    isApplied = true
    isOpen.value = false
    await preview.apply(store, options.value)
  }

  return { canApply, apply }
}
