import { isEqual } from 'es-toolkit'

import type { EditorContext, EditorState } from '#core/editor/types'

type Guides = EditorState['guides']

const never = () => false

/** What the canvas draws over the layers while the pointer is at work: none of it is saved. */
export function createSelectionOverlayActions(ctx: EditorContext) {
  /** Sets one of the state's overlays, repainting unless it is the `same` as the one shown. */
  const overlay =
    <Field extends keyof EditorState>(
      field: Field,
      same: (shown: EditorState[Field], next: EditorState[Field]) => boolean = Object.is
    ) =>
    (next: EditorState[Field]): void => {
      if (same(ctx.state[field], next)) return
      ctx.state[field] = next
      ctx.requestRepaint()
    }

  const guideOverlay =
    <Field extends keyof Guides>(
      field: Field,
      same: (shown: Guides[Field], next: Guides[Field]) => boolean = never
    ) =>
    (next: Guides[Field]): void => {
      if (same(ctx.state.guides[field], next)) return
      ctx.state.guides[field] = next
      ctx.requestRepaint()
    }

  /** Selects a guide, which takes the selection from the layers. */
  function setSelectedGuide(guide: Guides['selected']) {
    ctx.state.guides.selected = guide
    if (guide) ctx.setSelectedIds(new Set())
    ctx.requestRepaint()
  }

  function setRotationPreview(preview: EditorState['rotationPreview']) {
    if (!preview && !ctx.state.rotationPreview) return
    ctx.state.rotationPreview = preview
    ctx.emitEditorEvent('rotation:preview-changed', preview)
    ctx.requestRepaint()
  }

  return {
    setMarquee: overlay('marquee', never),
    setSnapGuides: overlay('snapGuides', never),
    setGuidePreview: guideOverlay('preview'),
    setHoveredGuide: guideOverlay('hovered', isEqual),
    setGuideRedline: guideOverlay('redline'),
    setSelectedGuide,
    setRotationPreview,
    setHoveredNode: overlay('hoveredNodeId'),
    setTransforming: overlay('transforming'),
    setCarried: overlay('carried'),
    /**
     * Shows on the canvas which layer the code editor's cursor is in. Hover has a mark of its own.
     */
    setCodeFocusNode: overlay('codeFocusNodeId'),
    setMeasurementMode: overlay('measurementMode'),
    setDropTarget: overlay('dropTargetId'),
    setLayoutInsertIndicator: overlay('layoutInsertIndicator'),
    setAutoLayoutHover: overlay('autoLayoutHover', isEqual),
    setCornerRadiusHandle: overlay('cornerRadiusHandle', isEqual),
    setGradientEdit: overlay('gradientEdit', isEqual),
    setBlurEdit: overlay('blurEdit', isEqual),
    setSmartSelectionHandle: overlay('smartSelectionHandle', isEqual),
    setScreenArrowDrag: overlay('screenArrowDrag', isEqual)
  }
}
