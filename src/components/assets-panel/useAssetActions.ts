import { shallowRef } from 'vue'

import { publishingName } from '@kalka/core/library'
import { cycleSafeParent } from '@kalka/scene-graph'
import { LIBRARY_ASSET_MIME } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import type { Asset, DocumentAsset } from '@/app/editor/assets/catalog'
import { useLibraryService } from '@/app/libraries'

/** What a drag of an asset carries: a library's own id, as it joins the document on the drop. */
function assetPayload(asset: Asset): { type: string; id: string } | null {
  if (asset.origin === 'library') return { type: LIBRARY_ASSET_MIME, id: asset.id }
  return asset.componentId ? { type: 'application/x-kalka-component', id: asset.componentId } : null
}

/** What the assets panel does with an asset. `joiningId` is the library's one on its way in. */
export function useAssetActions() {
  const editor = useEditorStore()
  const libraries = useLibraryService()
  const joiningId = shallowRef<string>()

  async function componentFor(asset: Asset): Promise<string | null> {
    if (asset.origin === 'document') return asset.componentId
    joiningId.value = asset.id
    try {
      const { libraryId, revisionId, key } = asset
      return (await libraries.materialize(editor, libraryId, revisionId, key)).componentId
    } finally {
      joiningId.value = undefined
    }
  }

  /** Puts an instance in the middle of the view, inside the container being edited, if any. */
  async function insert(asset: Asset) {
    const component = editor.graph.getNode((await componentFor(asset)) ?? '')
    if (!component) return
    const { graph, state } = editor
    const page = state.currentPageId
    const parent = cycleSafeParent(graph, state.enteredContainerId ?? page, [component.id])
    const middle = editor.viewportCanvasCenter()
    const { x, y } = editor.screenToCanvas(middle.x, middle.y)
    const origin = parent === page ? { x: 0, y: 0 } : graph.getAbsolutePosition(parent)
    editor.createInstanceFromComponent(
      component.id,
      x - origin.x - component.width / 2,
      y - origin.y - component.height / 2,
      parent
    )
    editor.requestRender()
  }

  function drag({ dataTransfer }: DragEvent, asset: Asset) {
    const payload = assetPayload(asset)
    if (!dataTransfer || !payload) return
    dataTransfer.setData(payload.type, payload.id)
    dataTransfer.effectAllowed = 'copy'
  }

  /** Figma's Hide when publishing: a leading `.` in the name keeps a component out of its library. */
  function toggleHidden({ id, name, hidden }: DocumentAsset) {
    editor.updateNodeWithUndo(id, { name: publishingName(name, !hidden) }, 'Hide when publishing')
  }

  function goToMain({ id }: DocumentAsset) {
    void editor.focusComponent(id)
  }

  return { joiningId, insert, drag, toggleHidden, goToMain }
}
