import { hasInjectionContext, inject, provide, shallowRef, watch, type InjectionKey } from 'vue'

import { provideEditor } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/session'

export type { EditorStore }

/** The store of the tab in front, if it shows a document. */
const inFront = shallowRef<EditorStore>()

export function useActiveEditorStoreRef() {
  return inFront
}

export function setActiveEditorStore(store: EditorStore): void {
  inFront.value = store
}

export function getActiveEditorStoreOrNull(): EditorStore | null {
  return inFront.value ?? null
}

export function getActiveEditorStore(): EditorStore {
  if (inFront.value) return inFront.value
  throw new Error('No document is open')
}

/** Stands for whichever store is in front when it is used, with some members of its own. */
function whicheverIsInFront(own: Partial<EditorStore> = {}): EditorStore {
  return new Proxy({} as EditorStore, {
    get: (_, member) => Reflect.get(member in own ? own : getActiveEditorStore(), member)
  })
}

const TAB_STORE: InjectionKey<EditorStore> = Symbol('kalka-tab-store')

/**
 * Fixes the store that components below a tab get from `useEditorStore` and `useEditor`. The
 * default is the active tab's store, which changes while a closing tab is still mounted: its canvas
 * would then release its renderers into the wrong document.
 */
export function provideTabEditorStore(store: EditorStore): void {
  provide(TAB_STORE, store)
  provideEditor(store)
}

const storeInFront = whicheverIsInFront()

/** The store of the tab a component is in. Elsewhere, whichever store is in front. */
export function useEditorStore(): EditorStore {
  return hasInjectionContext() ? inject(TAB_STORE, storeInFront) : storeInFront
}

const followingStore = whicheverIsInFront({
  /** Listens to the store in front, and moves on to the next one as another tab comes to front. */
  onEditorEvent(event, handler) {
    const following = watch(
      inFront,
      (store, _, onCleanup) => {
        if (store) onCleanup(store.onEditorEvent(event, handler))
      },
      { immediate: true, flush: 'sync' }
    )
    return () => following.stop()
  }
})

/**
 * The editor for parts of the app that outlive tabs, such as menus, shortcuts and banners. What
 * they listen to follows the active tab, so they neither miss later documents' events nor keep a
 * closed document alive. A component inside a tab gets that tab's own store instead.
 */
export function useFollowingEditorStore(): EditorStore {
  return followingStore
}
