import { computed, ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

export interface ConversationRow {
  id: string
  title: string
  documentName: string
  /** When it last changed, as an ISO date. */
  updatedAt: string
  /** It belongs to the open document. */
  available: boolean
}

/** The conversations a search finds, in this document or in all of them. */
export function useConversationSearch(rows: () => readonly ConversationRow[]) {
  const t = useAIMessages()
  const search = ref('')
  /** Lists the conversations of every document, each with the name of its own. */
  const everywhere = ref(false)
  const scopes = computed(() => [
    { everywhere: false, label: t.value.thisDocument },
    { everywhere: true, label: t.value.allDocuments }
  ])
  const found = computed(() => {
    const wanted = search.value.trim().toLocaleLowerCase()
    return rows().filter((row) => {
      if (!everywhere.value && !row.available) return false
      return `${row.title} ${row.documentName}`.toLocaleLowerCase().includes(wanted)
    })
  })
  return { everywhere, found, scopes, search }
}
