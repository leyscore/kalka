import { refDebounced, useFileDialog } from '@vueuse/core'
import { computed, ref } from 'vue'

import { parseDataTable } from '@kalka/core/editor'

import { loadDataFromURL, readDataFile } from '@/app/editor/sample-data/data'

/** How long typing rests before the text is read as rows. */
const SETTLE_MS = 150
const DATA_FILES = '.csv,.tsv,.json,.txt,text/csv,application/json'

/** The text a dialog fills layers from, pasted, read from a file or loaded from an address. */
export function useDataSource() {
  const text = ref('')
  const address = ref('')
  const authorization = ref('')
  const isLoading = ref(false)
  const error = ref('')

  const settled = refDebounced(text, SETTLE_MS)
  const table = computed(() => parseDataTable(settled.value))
  const isUnreadable = computed(() => settled.value.trim() !== '' && !table.value)

  async function take(read: () => Promise<string>) {
    error.value = ''
    try {
      text.value = await read()
    } catch (reason) {
      error.value = reason instanceof Error ? reason.message : String(reason)
    }
  }

  async function load() {
    if (isLoading.value || !address.value.trim()) return
    isLoading.value = true
    await take(() => loadDataFromURL(address.value, authorization.value))
    isLoading.value = false
  }

  const { open: pickFile, onChange } = useFileDialog({
    accept: DATA_FILES,
    multiple: false,
    reset: true
  })
  onChange((files) => {
    const file = files?.[0]
    if (file) void take(() => readDataFile(file))
  })

  return { text, address, authorization, isLoading, error, table, isUnreadable, load, pickFile }
}
