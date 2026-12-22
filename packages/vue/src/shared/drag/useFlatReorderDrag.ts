import {
  attachInstruction,
  extractInstruction,
  type Instruction
} from '@atlaskit/pragmatic-drag-and-drop-hitbox/list-item'
import { getReorderDestinationIndex } from '@atlaskit/pragmatic-drag-and-drop-hitbox/util/get-reorder-destination-index'
import { combine } from '@atlaskit/pragmatic-drag-and-drop/combine'
import {
  draggable,
  dropTargetForElements,
  monitorForElements
} from '@atlaskit/pragmatic-drag-and-drop/element/adapter'
import { computed, onScopeDispose, ref, shallowRef } from 'vue'

export type FlatReorderAxis = 'vertical' | 'horizontal'
/** Which side of the item under the pointer a drop would land on. */
export type FlatReorderInstruction = Extract<
  Instruction,
  { operation: 'reorder-before' | 'reorder-after' }
>

export interface FlatReorderItem {
  id: string
}

export interface UseFlatReorderDragOptions<TItem extends FlatReorderItem> {
  items: () => readonly TItem[]
  /** Called with the place in the list that the dropped item takes. */
  onMove: (sourceId: string, targetIndex: number) => void
  /** Which way the list runs: down unless set. */
  axis?: FlatReorderAxis
  /** The id an item is dragged by, when it is not the one it has. */
  getId?: (item: TItem) => string
}

/** The sides of an item, before and after it, along each way a list runs. */
const EDGES = { vertical: ['top', 'bottom'], horizontal: ['left', 'right'] } as const

type DragData = Record<string | symbol, unknown>

function idOf({ id }: DragData): string | null {
  return typeof id === 'string' && id ? id : null
}

/** What dropping on an item would do, when that is to land beside it. */
function landingOf(data: DragData): FlatReorderInstruction | null {
  const instruction = extractInstruction(data)
  if (!instruction || instruction.blocked || instruction.operation === 'combine') return null
  return instruction
}

/** Drags the items of a list without nesting to another place in it. */
export function useFlatReorderDrag<TItem extends FlatReorderItem>({
  items,
  onMove,
  axis = 'vertical',
  getId = ({ id }) => id
}: UseFlatReorderDragOptions<TItem>) {
  const draggingId = ref<string | null>(null)
  /** Where a drop would land now. */
  const landing = shallowRef<{ id: string; instruction: FlatReorderInstruction } | null>(null)
  const clearLanding = () => {
    landing.value = null
  }

  /** The elements that are listened to, by the item they show. */
  const attached = new Map<string, { element: HTMLElement; detach: () => void }>()

  function detach(id: string): void {
    attached.get(id)?.detach()
    attached.delete(id)
  }

  function attach(element: HTMLElement, id: string): () => void {
    return combine(
      draggable({
        element,
        getInitialData: () => ({ id }),
        onDragStart: () => {
          draggingId.value = id
        },
        onDrop: () => {
          draggingId.value = null
        }
      }),
      dropTargetForElements({
        element,
        canDrop: ({ source }) => source.data.id !== id,
        // Past the ends of the list, the last item crossed keeps the drop.
        getIsSticky: () => true,
        getData: ({ input }) => {
          const operations = {
            'reorder-before': 'available',
            'reorder-after': 'available'
          } as const
          return attachInstruction({ id }, { element, input, axis, operations })
        },
        onDrag: ({ self }) => {
          const instruction = landingOf(self.data)
          landing.value = instruction && { id, instruction }
        },
        onDragLeave: clearLanding,
        onDrop: clearLanding
      })
    )
  }

  /** The ref function of an item's element: listens to it, and stops when it goes away. */
  function setupItem(element: HTMLElement | null, item: () => FlatReorderItem): void {
    const { id } = item()
    if (attached.get(id)?.element === element) return
    detach(id)
    if (element) attached.set(id, { element, detach: attach(element, id) })
  }

  function drop(sourceId: string, targetId: string, { operation }: FlatReorderInstruction): void {
    const ids = items().map(getId)
    const startIndex = ids.indexOf(sourceId)
    const [before, after] = EDGES[axis]
    const targetIndex = getReorderDestinationIndex({
      startIndex,
      indexOfTarget: ids.indexOf(targetId),
      closestEdgeOfTarget: operation === 'reorder-before' ? before : after,
      axis
    })
    if (targetIndex !== startIndex) onMove(sourceId, targetIndex)
  }

  const stopMonitor = monitorForElements({
    onDrop: ({ source, location }) => {
      const target = location.current.dropTargets.at(0)
      const instruction = target && landingOf(target.data)
      const sourceId = idOf(source.data)
      const targetId = target && idOf(target.data)
      if (!instruction || !sourceId || !targetId || sourceId === targetId) return
      drop(sourceId, targetId, instruction)
      draggingId.value = null
      clearLanding()
    }
  })

  onScopeDispose(() => {
    stopMonitor()
    for (const id of attached.keys()) detach(id)
  })

  return {
    draggingId,
    instruction: computed(() => landing.value?.instruction ?? null),
    instructionTargetId: computed(() => landing.value?.id ?? null),
    setupItem
  }
}
