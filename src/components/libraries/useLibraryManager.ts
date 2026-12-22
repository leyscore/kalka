import { computed, ref, shallowRef, watch, type Ref } from 'vue'

import type { EditorStore } from '@/app/editor/session'
import { notificationMessages } from '@/app/i18n/notifications'
import { createActiveStorageAdapter, storagePreferencesComplete } from '@/app/integrations/storage'
import { activeStorageProviderID } from '@/app/integrations/storage/preferences'
import {
  readLibraryCatalogSource,
  readLibraryPriority,
  StorageLibraryCatalog,
  type LibraryCatalogSource,
  type LibraryService
} from '@/app/libraries'
import { updateGroupsOnPage, type LibraryAssetUpdateGroup } from '@/app/libraries/updates'
import { toast } from '@/app/shell/ui'

/** Says why something about libraries failed. */
export function reportLibraryError(cause: unknown): void {
  const error = cause instanceof Error ? cause.message : String(cause)
  toast.error(notificationMessages.get().operationFailed({ error }))
}

/** The shared libraries of the storage set up in Settings. */
function storageCatalog(): StorageLibraryCatalog {
  const provider = activeStorageProviderID.value
  if (!storagePreferencesComplete(provider)) throw new Error('Storage is not configured')
  const { libraryObjects } = createActiveStorageAdapter(provider)
  if (!libraryObjects) throw new Error('Storage libraries are unavailable')
  return new StorageLibraryCatalog(libraryObjects)
}

/** What the libraries window shows and does, read again each time it opens or the page changes. */
export function useLibraryManager(
  open: Ref<boolean>,
  editor: EditorStore,
  service: LibraryService
) {
  const loading = ref(false)
  const applying = ref(false)
  const showAllPages = ref(false)
  const groups = shallowRef<LibraryAssetUpdateGroup[]>([])
  const updates = computed(() =>
    showAllPages.value
      ? groups.value
      : updateGroupsOnPage(editor.graph, groups.value, editor.state.currentPageId)
  )

  /** Runs one action at a time as far as `busy` shows, and reports why it failed. */
  async function run(busy: Ref<boolean>, action: () => Promise<unknown>): Promise<void> {
    busy.value = true
    try {
      await action()
    } catch (cause) {
      reportLibraryError(cause)
    } finally {
      busy.value = false
    }
  }

  let refreshes = 0
  async function refresh(): Promise<void> {
    const refreshed = ++refreshes
    const isCurrent = () => refreshed === refreshes
    loading.value = true
    try {
      await service.refresh(editor)
      const found = await service.getUpdateGroups(editor)
      if (isCurrent()) groups.value = found
    } catch (cause) {
      if (isCurrent()) reportLibraryError(cause)
    } finally {
      if (isCurrent()) loading.value = false
    }
  }

  const setSource = (source: LibraryCatalogSource) =>
    run(loading, async () => {
      if (source === 'storage') service.useStorageCatalog(storageCatalog())
      else service.useLocalCatalog()
      await refresh()
    })

  const isEnabled = (libraryId: string) =>
    editor.graph.enabledLibraries.get(libraryId)?.enabled === true

  const toggleLibrary = (libraryId: string) =>
    run(loading, async () => {
      await (isEnabled(libraryId)
        ? service.disable(editor, libraryId)
        : service.enable(editor, libraryId))
      await refresh()
    })

  /** Lists a library's assets before those of every other one. */
  function preferLibrary(libraryId: string): void {
    const priorities = service.summaries.value.map((item) => readLibraryPriority(item.libraryId))
    service.setPriority(libraryId, Math.max(0, ...priorities) + 1)
  }

  const apply = (toUpdate: LibraryAssetUpdateGroup[], label: string) =>
    run(applying, async () => {
      await service.applyUpdateGroups(editor, toUpdate, label)
      await refresh()
    })
  const updateAsset = (group: LibraryAssetUpdateGroup) => apply([group], `Update ${group.name}`)
  const updateAll = () => apply(updates.value, 'Update all library assets')

  watch(
    [open, () => editor.state.currentPageId],
    () => {
      if (open.value) void refresh()
    },
    { immediate: true }
  )
  // The window is mounted with the app, closed: the storage picked last time is connected then.
  if (!open.value && readLibraryCatalogSource() === 'storage') void setSource('storage')

  return {
    loading,
    applying,
    showAllPages,
    updates,
    isEnabled,
    setSource,
    toggleLibrary,
    preferLibrary,
    updateAsset,
    updateAll
  }
}
