import { ref } from 'vue'

/** The latest events of a demo, newest first, for a story to show and check. */
export function useEventLog(size = 4) {
  const entries = ref<string[]>([])
  function record(entry: string) {
    entries.value = [entry, ...entries.value.slice(0, size - 1)]
  }
  return { entries, record }
}
