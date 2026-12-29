import { shallowRef, type Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'

import { selectedTopLevelGuideFrameId, type createGuideInput } from '#vue/canvas/guides/input'
import { handlePenDragMove, releasePenDrag } from '#vue/canvas/pen/drag'
import { endPrototypeLink, movePrototypeLink, type createLinkPan } from '#vue/canvas/prototype-link'
import { endManualOverlayDrag, moveManualOverlay } from '#vue/canvas/prototype-overlay'
import { scaleFactor } from '#vue/canvas/scale/input'
import type { ScreenArrowInput } from '#vue/canvas/screen-arrows/input'
import { finishShapeBuilderDrag, moveShapeBuilderDrag } from '#vue/canvas/shape-builder/input'
import { selectTextTo } from '#vue/canvas/text-edit/input'
import { finishMarquee, handleMarqueeMove } from '#vue/canvas/transform/marquee'
import { finishVariableWidthDrag, moveVariableWidthDrag } from '#vue/canvas/variable-width/input'
import { handleBendHandleMove } from '#vue/canvas/vector-input/bend'
import { releaseNodeEdit } from '#vue/canvas/vector-input/input'
import { cancelBlurHandle, commitBlurHandle, handleBlurHandleMove } from '#vue/shared/input/blur'
import {
  cancelCornerRadius,
  commitCornerRadius,
  handleCornerRadiusMove
} from '#vue/shared/input/corner-radius'
import { handleDrawMove } from '#vue/shared/input/draw'
import {
  cancelGradientHandle,
  commitGradientHandle,
  handleGradientHandleMove
} from '#vue/shared/input/gradient'
import { handleMoveMove, handleMoveUp } from '#vue/shared/input/move'
import { handlePanMove } from '#vue/shared/input/pan'
import { applyResize, commitResizePreview } from '#vue/shared/input/resize'
import { cancelRotation, commitRotation, handleRotateMove } from '#vue/shared/input/rotate'
import type { CanvasPress } from '#vue/shared/input/select'
import {
  cancelSmartSelection,
  commitSmartSelection,
  handleSmartSelectionMove
} from '#vue/shared/input/smart-selection'
import {
  cancelAutoLayoutValueDrag,
  commitAutoLayoutValueDrag,
  handleAutoLayoutValueMove
} from '#vue/shared/input/spacing-drag'
import type {
  DragBendHandle,
  DragEditHandle,
  DragEditNode,
  DragSmartSelection,
  DragState
} from '#vue/shared/input/types'
import { handleNodeEditMove } from '#vue/shared/input/vector'
import {
  cancelPathMarquee,
  finishPathMarquee,
  movePathMarquee
} from '#vue/shared/input/vector/marquee'
import { nodeEditMethods } from '#vue/shared/input/vector/state'

/** What one kind of drag does between its press and its release. */
export interface Gesture<Drag extends DragState = DragState> {
  move: (drag: Drag, at: CanvasPress) => void
  /** Keeps what the drag did, as one undo step. */
  release?: (drag: Drag) => void
  /** Puts back what the drag changed; without it the drag is only let go. */
  cancel?: (drag: Drag) => void
  /** Escape cancels it, instead of what Escape does otherwise. */
  escapes?: boolean
  /** Another press cancels it first, and the app's shortcuts leave Escape to it. */
  exclusive?: boolean
  /** Its release keeps the cursor and what is measured, for tools that go on from there. */
  staysOnTool?: boolean
}

export type Gestures = {
  [Type in DragState['type']]: Gesture<Extract<DragState, { type: Type }>>
}

interface GestureTools {
  editor: Editor
  guides: ReturnType<typeof createGuideInput>
  linkPan: ReturnType<typeof createLinkPan>
  arrows: ScreenArrowInput
  spaceHeld: Readonly<Ref<boolean>>
}

/** Every drag that can start on the canvas, and what it does as the pointer moves and lets go. */
export function createGestures(tools: GestureTools): Gestures {
  const { editor, guides, linkPan, arrows, spaceHeld } = tools
  const smartSelection: Gesture<DragSmartSelection> = {
    move: (drag, { cx, cy }) => handleSmartSelectionMove(drag, cx, cy, editor),
    release: (drag) => commitSmartSelection(drag, editor),
    cancel: (drag) => cancelSmartSelection(drag, editor),
    escapes: true
  }
  const editedPath = {
    release: (drag: DragBendHandle | DragEditHandle | DragEditNode) =>
      releaseNodeEdit(drag, editor),
    cancel: () => nodeEditMethods(editor).nodeEditCancelDrag?.(),
    staysOnTool: true
  }

  return {
    pan: { move: (drag, { event }) => handlePanMove(drag, event, editor) },
    marquee: {
      move: (drag, { cx, cy }) => handleMarqueeMove(editor, drag, cx, cy),
      release: (drag) => finishMarquee(editor, drag)
    },
    move: {
      move: (drag, { cx, cy, sx, sy, event }) =>
        handleMoveMove(drag, cx, cy, sx, sy, editor, event),
      release: (drag) => handleMoveUp(drag, editor),
      cancel: () => editor.setCarried(null)
    },
    resize: {
      move: (drag, { cx, cy, event }) =>
        applyResize(drag, cx, cy, event.shiftKey, editor, event.ctrlKey),
      release: (drag) => commitResizePreview(drag, editor)
    },
    rotate: {
      move: (drag, { cx, cy, event }) => handleRotateMove(drag, cx, cy, editor, event.shiftKey),
      release: (drag) => commitRotation(drag, editor),
      cancel: (drag) => cancelRotation(drag, editor),
      escapes: true
    },
    draw: {
      move: (drag, { cx, cy, event }) =>
        handleDrawMove(drag, cx, cy, event.shiftKey, event.ctrlKey),
      release: (drag) => drag.commit(),
      cancel: (drag) => drag.cancel(),
      escapes: true
    },
    guide: {
      move(drag, { cx, cy, sx, sy, event }) {
        const frameId = event.altKey && !drag.source ? selectedTopLevelGuideFrameId(editor) : null
        const deep = event.metaKey || event.ctrlKey
        guides.handleMove(drag, sx, sy, cx, cy, frameId ? { frameId, deep } : undefined)
      },
      release: (drag) => guides.finish(drag)
    },
    'text-select': {
      move: (_, { cx, cy }) => selectTextTo(editor, cx, cy),
      staysOnTool: true
    },

    'corner-radius': {
      move: (drag, { cx, cy }) => handleCornerRadiusMove(drag, cx, cy, editor),
      release: (drag) => commitCornerRadius(drag, editor),
      cancel: (drag) => cancelCornerRadius(drag, editor)
    },
    'gradient-handle': {
      move: (drag, { cx, cy }) => handleGradientHandleMove(drag, cx, cy, editor),
      release: (drag) => commitGradientHandle(drag, editor),
      cancel: (drag) => cancelGradientHandle(drag, editor)
    },
    'blur-handle': {
      move: (drag, { cx, cy }) => handleBlurHandleMove(drag, cx, cy, editor),
      release: (drag) => commitBlurHandle(drag, editor),
      cancel: (drag) => cancelBlurHandle(drag, editor)
    },
    'auto-layout-value': {
      move: (drag, { cx, cy }) => handleAutoLayoutValueMove(drag, cx, cy, editor),
      release: (drag) => commitAutoLayoutValueDrag(drag, editor),
      cancel: (drag) => cancelAutoLayoutValueDrag(drag, editor)
    },
    'smart-gap': smartSelection,
    'smart-reorder': smartSelection,

    'pen-drag': {
      move: (drag, { cx, cy, event }) =>
        handlePenDragMove(drag, cx, cy, spaceHeld.value, event, editor),
      release: () => releasePenDrag(editor),
      staysOnTool: true
    },
    'edit-node': {
      ...editedPath,
      move: (drag, { cx, cy, event }) => handleNodeEditMove(drag, cx, cy, editor, event)
    },
    'path-marquee': {
      move: (drag, { cx, cy }) => movePathMarquee(drag, cx, cy, editor),
      release: (drag) => finishPathMarquee(drag, editor),
      cancel: (drag) => cancelPathMarquee(drag, editor),
      escapes: true,
      exclusive: true
    },
    'edit-handle': {
      ...editedPath,
      move: (drag, { cx, cy, event }) => handleNodeEditMove(drag, cx, cy, editor, event)
    },
    'bend-handle': {
      ...editedPath,
      move: (drag, { cx, cy, event }) => handleBendHandleMove(drag, cx, cy, event, editor)
    },
    pencil: {
      move: (_, { cx, cy }) => editor.pencilExtend(cx, cy),
      release: () => editor.pencilCommit(),
      cancel: () => editor.pencilCancel(),
      escapes: true,
      staysOnTool: true
    },
    scale: {
      move: (drag, { cx, cy }) => drag.session.update(scaleFactor(drag, cx, cy)),
      release: (drag) => drag.session.commit(),
      cancel: (drag) => drag.session.cancel(),
      escapes: true,
      staysOnTool: true
    },
    'shape-builder': {
      move: (drag, { cx, cy }) => moveShapeBuilderDrag(drag, cx, cy, editor),
      release: (drag) => finishShapeBuilderDrag(drag, editor, true),
      cancel: (drag) => finishShapeBuilderDrag(drag, editor, false),
      escapes: true,
      staysOnTool: true
    },
    width: {
      move: (drag, { cx, cy }) => moveVariableWidthDrag(drag, cx, cy, editor),
      release: (drag) => finishVariableWidthDrag(drag, editor, true),
      cancel: (drag) => finishVariableWidthDrag(drag, editor, false),
      escapes: true,
      staysOnTool: true
    },

    'prototype-link': {
      move: (drag, at) => linkPan.move(at, (cx, cy) => movePrototypeLink(editor, drag, cx, cy)),
      release: (drag) => endPrototypeLink(shallowRef(drag), editor),
      staysOnTool: true
    },
    'screen-arrow': {
      move: (drag, at) => linkPan.move(at, (cx, cy) => arrows.follow(drag, cx, cy)),
      release: (drag) => arrows.release(drag),
      cancel: () => arrows.cancelDrag(),
      escapes: true,
      staysOnTool: true
    },
    'prototype-overlay': {
      move: (drag, { cx, cy }) => moveManualOverlay(editor, drag, cx, cy),
      release: (drag) => endManualOverlayDrag(shallowRef(drag), editor, true),
      cancel: (drag) => endManualOverlayDrag(shallowRef(drag), editor, false),
      escapes: true,
      staysOnTool: true
    }
  }
}
