import { useAIMessages } from '@kalka/vue'

import type { SuggestedMCPConnection } from '@/app/integrations/mcp'

/** What each library holds, in a few words. */
export function useLibraryWords() {
  const t = useAIMessages()
  return ({ key }: Pick<SuggestedMCPConnection, 'key'>): string =>
    ({
      inspo: t.value.libraryInspo,
      mobbin: t.value.libraryMobbin,
      refero: t.value.libraryRefero
    })[key]
}
