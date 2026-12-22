import { computed, ref } from 'vue'

import { useI18n } from '@kalka/vue'

import { whenChanged } from '@/app/home/when'
import { errorFacts } from '@/app/runtime/error'

/** What every list of files on Home does: searches names, writes dates, and says what failed. */
export function useFileList(query: () => string) {
  const { locale } = useI18n()
  const problem = ref<string | null>(null)
  const search = computed(() => query().trim().toLocaleLowerCase(locale.value))

  /** Whether the search, if any, is found in the text. */
  function matches(text: string): boolean {
    return !search.value || text.toLocaleLowerCase(locale.value).includes(search.value)
  }

  /** When a file last changed, in words or in `format`; nothing where that is unknown. */
  function dateOf(updatedAt: string | number, format?: Intl.DateTimeFormatOptions): string {
    const date = new Date(updatedAt)
    if (date.getTime() === 0) return ''
    return format
      ? date.toLocaleString(locale.value, format)
      : whenChanged(date.getTime(), locale.value)
  }

  /** Runs what a card was asked, showing over the list why it failed. False when it did. */
  async function attempt(action: () => unknown): Promise<boolean> {
    problem.value = null
    try {
      await action()
      return true
    } catch (error) {
      problem.value = errorFacts(error).message
      return false
    }
  }

  return { search, matches, dateOf, attempt, problem }
}
