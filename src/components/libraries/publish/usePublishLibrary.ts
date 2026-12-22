import { computed, ref, shallowRef, watch, type Ref } from 'vue'

import {
  ensureLibraryAssetKeys,
  publishableLibraryRoots,
  readSourceLibraryPublication,
  type LibraryAssetChange
} from '@kalka/core/library'
import type { SceneGraph } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/session'
import type { LibraryService } from '@/app/libraries'

/** What the publishing window lists of a change. */
export interface PublishableChange {
  key: string
  name: string
  kind: LibraryAssetChange['kind']
  isSet: boolean
}

/** Every component of a document that was never published. */
function firstPublication(graph: SceneGraph): PublishableChange[] {
  const keys = new Map(ensureLibraryAssetKeys(graph).map((item) => [item.nodeId, item.assetKey]))
  return publishableLibraryRoots(graph).map(({ id, name, type }) => ({
    key: keys.get(id) ?? id,
    name,
    kind: 'added',
    isSet: type === 'COMPONENT_SET'
  }))
}

/** The form that publishes the open document as a library, filled in each time it opens. */
export function usePublishLibrary(
  open: Ref<boolean>,
  editor: EditorStore,
  service: LibraryService
) {
  const { panels } = useI18n()
  const libraryId = ref('')
  const name = ref('')
  const description = ref('')
  const query = ref('')
  const error = ref('')
  const loading = ref(false)
  const publishing = ref(false)
  const changes = shallowRef<PublishableChange[]>([])
  const selected = shallowRef<ReadonlySet<string>>(new Set())

  /** Read each time the window opens: the graph does not say when it changes. */
  const publication = shallowRef<ReturnType<typeof readSourceLibraryPublication>>(null)
  const visible = computed(() => {
    const searched = query.value.trim().toLowerCase()
    return changes.value.filter((change) => change.name.toLowerCase().includes(searched))
  })
  /** The checkbox over the list, which stands for the changes the search shows. */
  const allSelected = computed<boolean | 'indeterminate'>(() => {
    const picked = visible.value.filter(({ key }) => selected.value.has(key))
    if (picked.length === 0) return false
    return picked.length === visible.value.length || 'indeterminate'
  })

  function select(keys: string[], isSelected: boolean): void {
    const next = new Set(selected.value)
    for (const key of keys) {
      if (isSelected) next.add(key)
      else next.delete(key)
    }
    selected.value = next
  }
  const selectVisible = (isSelected: boolean) =>
    select(
      visible.value.map(({ key }) => key),
      isSelected
    )

  /** Runs an action while `busy` shows, and keeps why it failed for the form to say. */
  async function run(busy: Ref<boolean>, action: () => Promise<void>): Promise<void> {
    busy.value = true
    error.value = ''
    try {
      await action()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : panels.value.libraryPublishFailed
    } finally {
      busy.value = false
    }
  }

  async function findChanges(): Promise<PublishableChange[]> {
    if (!publication.value) return firstPublication(editor.graph)
    const found = await service.discoverPublicationChanges(editor)
    return found.changes.map(({ kind, asset }) => {
      return { key: asset.key, name: asset.name, kind, isSet: asset.type === 'COMPONENT_SET' }
    })
  }

  /** The document the form was last filled in for: what was typed is not for another one. */
  let filledFor: SceneGraph | null = null
  async function fillIn(): Promise<void> {
    if (filledFor !== editor.graph) {
      filledFor = editor.graph
      libraryId.value = ''
      description.value = ''
    }
    query.value = ''
    publication.value = readSourceLibraryPublication(editor.graph)
    libraryId.value = publication.value?.libraryId ?? libraryId.value
    const documentName = editor.graph.getNode(editor.graph.rootId)?.name
    name.value = publication.value?.name ?? documentName ?? ''
    await run(loading, async () => {
      changes.value = await findChanges()
      selected.value = new Set(changes.value.map(({ key }) => key))
    })
  }

  async function publish(): Promise<void> {
    if (publishing.value || selected.value.size === 0) return
    const library = { libraryId: libraryId.value.trim(), name: name.value.trim() }
    // A missing field says so, rather than leaving the button doing nothing.
    if (!library.libraryId) error.value = panels.value.libraryIdRequired
    else if (!library.name) error.value = panels.value.libraryNameRequired
    else
      await run(publishing, async () => {
        await service.publishSelected(editor, {
          ...library,
          description: description.value,
          selectedAssetKeys: selected.value
        })
        open.value = false
      })
  }

  watch(
    open,
    (isOpen) => {
      if (isOpen) void fillIn()
    },
    // The window is mounted when it first opens, already open.
    { immediate: true }
  )

  return {
    libraryId,
    name,
    description,
    query,
    error,
    loading,
    publishing,
    publication,
    changes,
    visible,
    selected,
    allSelected,
    select,
    selectVisible,
    publish
  }
}
