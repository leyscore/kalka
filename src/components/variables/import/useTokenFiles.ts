import { useFileDialog } from '@vueuse/core'
import { ref, shallowRef } from 'vue'

import type { DesignTokenBundle } from '@kalka/core/io/formats/design-tokens'

import { DESIGN_TOKEN_FILE_ACCEPT, readDesignTokenFiles } from '@/app/editor/tokens/design-tokens'

/** Asks for token files, or archives of them, and reads them into what the import dialog shows. */
export function useTokenFiles(failed: (error: unknown) => void) {
  const bundle = shallowRef<DesignTokenBundle>()
  const shown = ref(false)

  async function read(files: File[]) {
    const [sources, { readDesignTokens }] = await Promise.all([
      readDesignTokenFiles(files),
      import('@kalka/core/io/formats/design-tokens')
    ])
    bundle.value = readDesignTokens(sources)
    shown.value = true
  }

  const { open, onChange } = useFileDialog({
    accept: DESIGN_TOKEN_FILE_ACCEPT,
    multiple: true,
    // Picking the same file again, once corrected, has to count as a change.
    reset: true
  })
  onChange((files) => {
    if (files?.length) read([...files]).catch(failed)
  })

  return { bundle, shown, open: () => open() }
}
