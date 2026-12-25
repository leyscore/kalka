import { imageDimensions } from '@kalka/scene-graph'
import type { MenuActionNode, MenuEntry, useMediaMessages, useMenuMessages } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import {
  canEnlarge,
  enlargePicture,
  ENLARGEMENTS,
  isRetouching,
  openRetouch,
  removeBackground,
  selectedPicture,
  startFromPicture
} from '@/app/editor/retouch'
import { canVectorizeImageNode, vectorizeImageNode } from '@/app/editor/vectorize'

import { SEPARATOR } from './separators'

/** What can be done to the image of the selected layer; no row when it shows none. */
export function imageRows(
  store: EditorStore,
  words: ReturnType<typeof useMediaMessages>['value']
): MenuEntry[] {
  const picture = selectedPicture(store)
  if (!picture) return []
  const disabled = isRetouching(store)
  const size = imageDimensions(store.graph.images.get(picture.hash) ?? new Uint8Array())
  const labels = { 2: words.enlargeTwice, 4: words.enlargeFourTimes }
  const larger = ENLARGEMENTS.filter((factor) => size && canEnlarge(size, factor)).map(
    (factor): MenuActionNode => ({
      label: labels[factor],
      testId: `context-enlarge-${factor}`,
      disabled,
      action: () => void enlargePicture(store, picture, factor)
    })
  )
  const rows: MenuActionNode[] = [
    {
      label: words.removeBackground,
      testId: 'context-remove-background',
      disabled,
      action: () => void removeBackground(store, picture)
    },
    {
      label: words.eraseOrChange,
      testId: 'context-retouch',
      disabled,
      action: () => openRetouch(picture)
    },
    ...larger,
    {
      label: words.startFromImage,
      testId: 'context-start-from-image',
      action: () => void startFromPicture(store, picture)
    }
  ]
  return [{ label: words.editImage, testId: 'context-edit-image', sub: rows }]
}

/** Turning the selected image into a vector, apart from the rows before it. */
export function vectorizeRows(
  store: EditorStore,
  words: ReturnType<typeof useMenuMessages>['value']
): MenuEntry[] {
  const [id] = store.state.selectedIds
  if (!id || !canVectorizeImageNode(store)) return []
  const action = () => void vectorizeImageNode(store, id)
  return [SEPARATOR, { label: words.convertToVector, testId: 'context-vectorize', action }]
}
