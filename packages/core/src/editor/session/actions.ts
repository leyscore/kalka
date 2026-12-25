import { createAlignmentActions } from '#core/editor/alignment'
import { createClipboardBridge } from '#core/editor/bridges/clipboard'
import { createComponentBridge } from '#core/editor/bridges/components'
import { createLintFixBridge } from '#core/editor/bridges/lint'
import { createStructureBridge } from '#core/editor/bridges/structure'
import { createUndoBridge } from '#core/editor/bridges/undo'
import { createClipboardActions } from '#core/editor/clipboard'
import { createClipboardPropertiesActions } from '#core/editor/clipboard/paste/properties'
import { createColorSpaceActions } from '#core/editor/color-space'
import { createComponentActions } from '#core/editor/components'
import { createDesignSystemActions } from '#core/editor/design-system'
import { createDesignTokenActions } from '#core/editor/design-tokens'
import { createFindActions } from '#core/editor/find'
import { createGuideActions } from '#core/editor/guides'
import { createIconActions } from '#core/editor/icons'
import { createDesignIssueActions } from '#core/editor/issues'
import { createLaunchActions } from '#core/editor/launch'
import { createNodeActions } from '#core/editor/nodes'
import { createPageElementActions } from '#core/editor/page-elements/actions'
import { createPageActions } from '#core/editor/pages'
import { createPlayActions } from '#core/editor/play/actions'
import { createPrototypeActions } from '#core/editor/play/connections'
import { createSampleDataActions } from '#core/editor/sample-data'
import { createScreenArrowActions } from '#core/editor/screen-arrows'
import { createSelectionActions } from '#core/editor/selection'
import { createShapeActions } from '#core/editor/shapes'
import { createSharedStyleActions } from '#core/editor/shared-styles'
import { createStructureActions } from '#core/editor/structure'
import { createTextActions } from '#core/editor/text'
import { createThumbnailActions } from '#core/editor/thumbnail'
import { createTweakActions } from '#core/editor/tweaks'
import type { EditorContext } from '#core/editor/types'
import { createUndoActions } from '#core/editor/undo'
import { createVariableActions } from '#core/editor/variables'
import { createVectorizeActions } from '#core/editor/vectorize'
import { createViewportActions } from '#core/editor/viewport'

/**
 * Every command of an editor, in one object. A later group replaces a command of the same name in
 * an earlier one: the bridges at the end give commands that work on given layers the selection.
 */
export function createEditorActions(ctx: EditorContext) {
  const selection = createSelectionActions(ctx)
  const pages = createPageActions(ctx)
  const structure = createStructureActions(ctx)
  const clipboard = createClipboardActions(ctx)
  const nodes = createNodeActions(ctx)
  const variables = createVariableActions(ctx)
  const styles = createSharedStyleActions(ctx, nodes)
  const history = createUndoActions(ctx)
  const clipboardCommands = createClipboardBridge(clipboard, selection)
  const { updateNodeWithUndo } = nodes

  return {
    ...selection,
    ...pages,
    ...createGuideActions(ctx),
    ...createDesignIssueActions(ctx),
    ...createShapeActions(ctx),
    ...structure,
    ...nodes,
    ...createAlignmentActions(ctx),
    ...createPlayActions(ctx),
    ...createPrototypeActions(ctx, updateNodeWithUndo),
    ...createScreenArrowActions(ctx),
    ...createLaunchActions(ctx, updateNodeWithUndo),
    ...createVectorizeActions(ctx),
    ...createIconActions(ctx),
    ...variables,
    ...createDesignTokenActions(ctx, variables, nodes, styles),
    ...createDesignSystemActions(ctx),
    ...createTweakActions(ctx, variables, nodes),
    ...styles,
    ...createFindActions(ctx, nodes),
    ...createSampleDataActions(ctx, nodes),
    ...createTextActions(ctx, { deleteNodes: clipboard.deleteNodes }),
    ...createViewportActions(ctx),
    ...createUndoBridge(history, selection, nodes),
    ...createColorSpaceActions(ctx),
    ...createThumbnailActions(ctx),
    ...clipboardCommands,
    ...createPageElementActions(ctx, history, clipboardCommands),
    ...createClipboardPropertiesActions(ctx, updateNodeWithUndo, clipboard.loadFontsForNodes),
    ...createComponentBridge(createComponentActions(ctx), selection, pages),
    ...createStructureBridge(structure, selection),
    ...createLintFixBridge(ctx, { ...nodes, ...structure, ...clipboard })
  }
}
