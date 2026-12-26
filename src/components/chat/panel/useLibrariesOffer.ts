import { computed, shallowRef, watch } from 'vue'

import {
  referenceLibrariesDismissed,
  useReferenceLibraries
} from '@/app/integrations/mcp/libraries'
import { aiHidden } from '@/app/settings/preferences/store'

/**
 * The offer to connect a design-reference library, one line above the field. It comes with the
 * first run and stays until a library is connected or the line is closed, which is for good.
 */
export function useLibrariesOffer(isWorking: () => boolean) {
  const { connected } = useReferenceLibraries()
  const offered = shallowRef(false)
  watch(isWorking, (working) => {
    offered.value ||= working && !connected.value && !referenceLibrariesDismissed.value
  })

  return {
    open: computed(
      () =>
        offered.value && !connected.value && !referenceLibrariesDismissed.value && !aiHidden.value
    ),
    dismiss() {
      referenceLibrariesDismissed.value = true
    }
  }
}
