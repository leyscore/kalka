import { computed, shallowRef, watch } from 'vue'

import {
  referenceLibrariesDismissed,
  useReferenceLibraries
} from '@/app/integrations/mcp/libraries'
import { aiHidden } from '@/app/settings/preferences/store'

/**
 * The offer to connect a design-reference library. It comes with the first run and stays until
 * closed, so it never covers an idle chat and never goes while being read.
 */
export function useLibrariesOffer(isWorking: () => boolean) {
  const { connect, connected, libraries } = useReferenceLibraries()
  const offered = shallowRef(false)
  watch(isWorking, (working) => {
    offered.value ||= working && !connected.value && !referenceLibrariesDismissed.value
  })

  return {
    libraries,
    connect,
    open: computed(() => offered.value && !referenceLibrariesDismissed.value && !aiHidden.value),
    dismiss() {
      referenceLibrariesDismissed.value = true
    }
  }
}
