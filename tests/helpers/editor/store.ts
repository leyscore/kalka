import type { JSHandle, Page } from '@playwright/test'

import type { EditorStore } from '@/app/editor/active-store'

/**
 * The open document's store, for a driver to set a scene in or read one from. Take it again after
 * a navigation or a change of tab.
 */
export function editorStore(page: Page): Promise<JSHandle<EditorStore>> {
  return page.evaluateHandle(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('The editor has no open document')
    return store
  })
}
