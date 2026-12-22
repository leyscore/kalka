import { computed } from 'vue'
import IconReview from '~icons/hugeicons/checkmark-badge-01'
import IconStates from '~icons/hugeicons/grid-view'
import IconVersions from '~icons/hugeicons/layers-01'
import IconPhone from '~icons/hugeicons/smart-phone-01'

import { breakpointsOf } from '@kalka/scene-graph'
import { useAIMessages, useI18n, useReviewMessages, useVersionsMessages } from '@kalka/vue'

import { askForVersions } from '@/app/ai/chat/prompt-bar'
import { screenOf } from '@/app/ai/versions/frames'
import { queueVersionJob } from '@/app/ai/versions/requests'
import { useEditorStore } from '@/app/editor/active-store'
import { addBreakpoint, BREAKPOINT_PRESETS } from '@/app/editor/breakpoints/actions'
import { requestReview } from '@/app/review/use'

const VERSIONS = 3
const PHONE = BREAKPOINT_PRESETS.find(({ key }) => key === 'phone')

/** What an agent does well with one screen: the one selected, else the first of the page. */
export function useScreenIdeas() {
  const store = useEditorStore()
  const { panels } = useI18n()
  const ai = useAIMessages()
  const reviews = useReviewMessages()
  const versions = useVersionsMessages()

  const screen = computed(() => {
    void store.state.sceneVersion
    const [selected] = store.state.selectedIds
    const own = selected === undefined ? undefined : screenOf(store.graph, selected)
    const first = store.graph.getChildren(store.state.currentPageId).find(isScreen)
    const found = own && isScreen(own) ? own : first
    return found ? { id: found.id, name: found.name } : null
  })
  /** A phone version is offered once, on a screen wider than a phone that is not one itself. */
  const phoneMissing = computed(() => {
    void store.state.sceneVersion
    const node = screen.value && store.graph.getNode(screen.value.id)
    if (!node || !PHONE || node.responsiveSource || node.width <= PHONE.width) return false
    return !breakpointsOf(store.graph, node.id).some(({ width }) => width === PHONE.width)
  })

  const ideas = computed(() => {
    const id = screen.value?.id
    if (id === undefined) return []
    return [
      {
        icon: IconVersions,
        label: versions.value.makeThree,
        run() {
          store.select([id])
          askForVersions(VERSIONS)
        }
      },
      ...(phoneMissing.value && PHONE
        ? [
            {
              icon: IconPhone,
              label: ai.value.ideaPhone,
              run: () => void addBreakpoint(store, id, PHONE.width, panels.value.breakpointPhone)
            }
          ]
        : []),
      {
        icon: IconStates,
        label: ai.value.ideaStates,
        run: () => queueVersionJob({ kind: 'states', store, screenId: id })
      },
      {
        icon: IconReview,
        label: ai.value.ideaReview,
        run: () => void requestReview(store, reviews.value, [id])
      }
    ]
  })
  return { ideas, screen }
}

function isScreen({ type, visible }: { type: string; visible: boolean }): boolean {
  return type === 'FRAME' && visible
}
