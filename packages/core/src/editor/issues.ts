import { isEqual } from 'es-toolkit'

import type {
  DesignIssueHighlight,
  DesignIssueMarker,
  DesignIssueOverlay
} from '#core/canvas/issues/types'

import type { EditorContext } from './types'

const NOTHING_SHOWN: DesignIssueOverlay = { markers: [], highlight: null, hoveredMarkerKey: null }

/**
 * What the canvas marks and outlines of the design check's results; the check itself runs
 * outside the editor.
 */
export function createDesignIssueActions({ state, requestRepaint }: EditorContext) {
  function show(change: Partial<DesignIssueOverlay>) {
    const shown = state.designIssues ?? NOTHING_SHOWN
    const next = { ...shown, ...change }
    if (isEqual(next, shown)) return
    state.designIssues = next
    requestRepaint()
  }

  return {
    setDesignIssueMarkers: (markers: readonly DesignIssueMarker[]) => show({ markers }),
    setDesignIssueHighlight: (highlight: DesignIssueHighlight | null) => show({ highlight }),
    setHoveredIssueMarker: (hoveredMarkerKey: string | null) => show({ hoveredMarkerKey }),
    clearDesignIssues() {
      if (!state.designIssues) return
      state.designIssues = null
      requestRepaint()
    }
  }
}
