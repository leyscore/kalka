import { onScopeDispose, watch, type Ref } from 'vue'

import { attachFlip, type FlipOptions } from './flip'

/** Slides a list's rows to their new place while the container is mounted. */
export function useFlip(
  container: Readonly<Ref<HTMLElement | null | undefined>>,
  options: FlipOptions
) {
  let detach: (() => void) | null = null
  watch(
    container,
    (element) => {
      detach?.()
      detach = element ? attachFlip(element, options) : null
    },
    { immediate: true, flush: 'post' }
  )
  onScopeDispose(() => detach?.())
}
